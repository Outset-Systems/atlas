import ipaddress
import re
from datetime import datetime, timezone

from sqlalchemy import select

from store.labdata import get_site
from store.layout import auto_layout
from store.models import Node, ObservedNode, Site

from . import review
from .common import ensure_uncharted, slugify, subnet_index, zone_for_ip
from .scan import NmapError, parse_nmap_xml

NO_IP = {None, "", "—", "-"}


def _short(hostname):
    return (hostname or "").split(".")[0]


def _address(text):
    raw = review.clean(text)
    try:
        ipaddress.ip_address(raw)
        return raw
    except ValueError:
        found = review.address(raw)
        return None if found == "—" else found


def _digits(mac):
    text = str(mac or "").lower()
    bare = re.sub(r"[^0-9a-f]", "", text)
    return bare if len(bare) == 12 else text


def import_observations(session, hosts, site_slug, source="nmap", promote=False):
    now = datetime.now(timezone.utc)
    stats = {"observed_new": 0, "observed_seen": 0, "matched": 0,
             "undocumented": 0, "promoted": 0, "placed": 0}

    site = get_site(session, site_slug)
    if site is None:
        site = Site(slug=site_slug, name=site_slug)
        session.add(site)
        session.flush()

    nodes = list(session.scalars(select(Node).where(Node.site_id == site.id)))
    by_ip = {n.ip: n for n in nodes if n.ip not in NO_IP and n.status != "retired"}
    by_mac = {_digits(n.external_ref[4:]): n for n in nodes
              if (n.external_ref or "").startswith("mac:") and n.status != "retired"}
    by_slug = {n.slug: n for n in nodes}
    node_sort = max([n.sort_order for n in nodes] + [-1]) + 1
    nets = subnet_index(session, site)

    promoted_any = False
    for host in hosts:
        ip, mac = host.get("ip"), host.get("mac")
        at = _address(ip)
        node = by_ip.get(ip) or by_ip.get(at)
        if node is None and mac and ip in NO_IP:
            node = by_mac.get(_digits(mac))

        if node is None and promote and (at or (ip in NO_IP and mac)):
            name = review.clean(_short(host.get("hostname"))) or at or review.clean(mac)
            slug = slugify(name)
            if slug in by_slug:
                slug = slugify(f"{name}-{at or mac}")
            zone_slug = zone_for_ip(nets, at) or ensure_uncharted(session, site).slug
            node = Node(
                site_id=site.id, slug=slug, name=name, kind="unknown",
                zone_slug=zone_slug, role="Discovered device", lore="",
                ip=at, hw=review.clean(host.get("vendor")) or None, scroll=None,
                external_source=source, external_ref=f"ip:{at}" if at else f"mac:{mac}",
                sort_order=node_sort, extra_json={},
            )
            session.add(node)
            node_sort += 1
            by_slug[slug] = node
            if at:
                by_ip[at] = node
            else:
                by_mac[_digits(mac)] = node
            promoted_any = True
            stats["promoted"] += 1

        if node is not None:
            stats["matched"] += 1
        else:
            stats["undocumented"] += 1

        q = select(ObservedNode).where(ObservedNode.site_id == site.id,
                                       ObservedNode.ip == ip)
        q = q.where(ObservedNode.mac.is_(None) if mac is None else ObservedNode.mac == mac)
        obs = session.scalar(q)
        if obs is None:
            obs = ObservedNode(site_id=site.id, ip=ip, mac=mac, first_seen=now)
            session.add(obs)
            stats["observed_new"] += 1
        else:
            stats["observed_seen"] += 1
        obs.hostname = host.get("hostname") or obs.hostname
        obs.source = source
        obs.last_seen = now
        obs.raw_json = {k: v for k, v in host.items() if k not in ("ip", "mac")}
        session.flush()
        obs.matched_node_id = node.id if node is not None else None

    if promoted_any:
        session.flush()
        stats["placed"] = auto_layout(session, site)
    if stats["promoted"]:
        site.data_version = (site.data_version or 0) + 1
        site.updated_at = now
    session.flush()
    session.expire(site, ["zones", "nodes", "routes"])
    return stats


def undocumented(session, site_slug):
    site = get_site(session, site_slug)
    if site is None:
        return []
    return list(session.scalars(
        select(ObservedNode)
        .where(ObservedNode.site_id == site.id, ObservedNode.matched_node_id.is_(None))
        .order_by(ObservedNode.ip)
    ))
