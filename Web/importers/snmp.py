import ipaddress
import time

import demofigures
import integrations
import schema
import settings

from . import review, snmp_wire
from .wire import CredentialRefused, Refused, plural

KEY = "snmp"
SURVEY_BUDGET_S = 45.0


OID_SYS_DESCR = (1, 3, 6, 1, 2, 1, 1, 1, 0)
OID_SYS_OBJECT_ID = (1, 3, 6, 1, 2, 1, 1, 2, 0)
OID_SYS_UPTIME = (1, 3, 6, 1, 2, 1, 1, 3, 0)
OID_SYS_NAME = (1, 3, 6, 1, 2, 1, 1, 5, 0)
OID_BRIDGE_MAC = (1, 3, 6, 1, 2, 1, 17, 1, 1, 0)
OID_LLDP_LOC_CHASSIS_SUBTYPE = (1, 0, 8802, 1, 1, 2, 1, 3, 1, 0)
OID_LLDP_LOC_CHASSIS_ID = (1, 0, 8802, 1, 1, 2, 1, 3, 2, 0)

OID_IF_DESCR = (1, 3, 6, 1, 2, 1, 2, 2, 1, 2)
OID_IF_TYPE = (1, 3, 6, 1, 2, 1, 2, 2, 1, 3)
OID_IF_SPEED = (1, 3, 6, 1, 2, 1, 2, 2, 1, 5)
OID_IF_PHYS_ADDR = (1, 3, 6, 1, 2, 1, 2, 2, 1, 6)
OID_IF_ADMIN_STATUS = (1, 3, 6, 1, 2, 1, 2, 2, 1, 7)
OID_IF_OPER_STATUS = (1, 3, 6, 1, 2, 1, 2, 2, 1, 8)
OID_IF_NAME = (1, 3, 6, 1, 2, 1, 31, 1, 1, 1, 1)
OID_IF_HIGH_SPEED = (1, 3, 6, 1, 2, 1, 31, 1, 1, 1, 15)
OID_IF_ALIAS = (1, 3, 6, 1, 2, 1, 31, 1, 1, 1, 18)

OID_LLDP_LOC_PORT_ID = (1, 0, 8802, 1, 1, 2, 1, 3, 7, 1, 3)
OID_LLDP_LOC_PORT_DESC = (1, 0, 8802, 1, 1, 2, 1, 3, 7, 1, 4)
OID_LLDP_REM_CHASSIS_SUBTYPE = (1, 0, 8802, 1, 1, 2, 1, 4, 1, 1, 4)
OID_LLDP_REM_CHASSIS_ID = (1, 0, 8802, 1, 1, 2, 1, 4, 1, 1, 5)
OID_LLDP_REM_PORT_SUBTYPE = (1, 0, 8802, 1, 1, 2, 1, 4, 1, 1, 6)
OID_LLDP_REM_PORT_ID = (1, 0, 8802, 1, 1, 2, 1, 4, 1, 1, 7)
OID_LLDP_REM_SYS_NAME = (1, 0, 8802, 1, 1, 2, 1, 4, 1, 1, 9)
OID_LLDP_REM_MAN_ADDR = (1, 0, 8802, 1, 1, 2, 1, 4, 2, 1, 4)

_PHYSICAL_IF_TYPES = frozenset((6, 62, 69, 117))

_VENDORS = {
    9: ("Cisco", ""),
    11: ("HP", ""),
    43: ("3Com", "switch"),
    318: ("APC", ""),
    674: ("Dell", ""),
    2636: ("Juniper", ""),
    3808: ("CyberPower", ""),
    4526: ("Netgear", "switch"),
    6574: ("Synology", "storage"),
    8072: ("Net-SNMP", ""),
    11863: ("TP-Link", "switch"),
    12325: ("pfSense", "firewall"),
    12356: ("Fortinet", "firewall"),
    14823: ("Aruba", ""),
    14988: ("MikroTik", ""),
    24681: ("QNAP", "storage"),
    30065: ("Arista", "switch"),
    41112: ("Ubiquiti", ""),
    4413: ("Broadcom", "switch"),
    534: ("Eaton", ""),
}


def _text(val):
    if isinstance(val, (bytes, bytearray)):
        return review.clean(val.decode("utf-8", errors="replace"))
    if isinstance(val, str):
        return review.clean(val)
    return ""


def _mac_from_bytes(val):
    if isinstance(val, (bytes, bytearray)) and len(val) == 6:
        if any(val):
            return schema.mac_key(":".join(f"{b:02x}" for b in val))
        return ""
    if isinstance(val, str):
        return schema.mac_key(val)
    return ""


def _uptime_words(ticks):
    if not isinstance(ticks, int) or ticks < 0:
        return ""
    secs = ticks // 100
    days, rem = divmod(secs, 86400)
    hours, rem = divmod(rem, 3600)
    mins = rem // 60
    if days:
        return f"up {days}d {hours}h"
    if hours:
        return f"up {hours}h {mins}m"
    return f"up {mins}m"


def _vendor_of(sys_oid, sys_descr):
    vendor, device = "", ""
    if isinstance(sys_oid, tuple) and len(sys_oid) >= 7 and sys_oid[:6] == (1, 3, 6, 1, 4, 1):
        vendor, device = _VENDORS.get(sys_oid[6], ("", ""))
    low = (sys_descr or "").lower()
    if not device:
        if "switch" in low or "crs" in low or "catalyst" in low or "procurve" in low:
            device = "switch"
        elif "router" in low or "routeros" in low or "edgeos" in low:
            device = "router"
        elif "firewall" in low or "opnsense" in low or "pfsense" in low or "fortigate" in low:
            device = "firewall"
        elif "synology" in low or "truenas" in low or "qnap" in low:
            device = "storage"
    return vendor, device


def _speed_label(high_mbps, bps):
    mbps = 0
    if isinstance(high_mbps, int) and high_mbps > 0:
        mbps = high_mbps
    elif isinstance(bps, int) and 0 < bps < 4294967295:
        mbps = bps // 1_000_000
    if mbps <= 0:
        return ""
    if mbps >= 1000:
        g = mbps / 1000
        return f"{g:g}G"
    return f"{mbps}M"


def _port_kind(name, descr):
    combined = f"{name} {descr}".lower()
    if any(k in combined for k in ("sfp+", "sfpplus", "sfp28", "qsfp", "xfp", "10g", "25g", "40g", "100g")):
        return "sfp+"
    if any(k in combined for k in ("sfp", "fiber", "fibre", "optic")):
        return "sfp"
    return "rj45"


def _table_by_index(rows, prefix_len):
    out = {}
    for oid, val in rows:
        if len(oid) > prefix_len:
            out[oid[prefix_len:]] = val
    return out


def _lldp_port_text(subtype, raw):
    if subtype == 3:
        mac = _mac_from_bytes(raw)
        if mac:
            return mac
    if isinstance(raw, (bytes, bytearray)):
        if all(32 <= b < 127 for b in raw):
            return review.clean(raw.decode("ascii"), 40)
        if len(raw) == 6:
            return _mac_from_bytes(raw)
    return review.clean(_text(raw), 40)


def read_device(client, target_label):
    sys_vals = client.get([
        OID_SYS_DESCR, OID_SYS_OBJECT_ID, OID_SYS_UPTIME, OID_SYS_NAME,
        OID_BRIDGE_MAC, OID_LLDP_LOC_CHASSIS_SUBTYPE, OID_LLDP_LOC_CHASSIS_ID,
    ])
    sys_descr = _text(sys_vals.get(OID_SYS_DESCR))
    sys_oid = sys_vals.get(OID_SYS_OBJECT_ID)
    sys_uptime = sys_vals.get(OID_SYS_UPTIME)
    sys_name = _text(sys_vals.get(OID_SYS_NAME))

    if_descr = _table_by_index(client.walk(OID_IF_DESCR), len(OID_IF_DESCR))
    if_type = _table_by_index(client.walk(OID_IF_TYPE), len(OID_IF_TYPE))
    if_speed = _table_by_index(client.walk(OID_IF_SPEED), len(OID_IF_SPEED))
    if_mac = _table_by_index(client.walk(OID_IF_PHYS_ADDR), len(OID_IF_PHYS_ADDR))
    if_admin = _table_by_index(client.walk(OID_IF_ADMIN_STATUS), len(OID_IF_ADMIN_STATUS))
    if_oper = _table_by_index(client.walk(OID_IF_OPER_STATUS), len(OID_IF_OPER_STATUS))
    if_name = _table_by_index(client.walk(OID_IF_NAME), len(OID_IF_NAME))
    if_high = _table_by_index(client.walk(OID_IF_HIGH_SPEED), len(OID_IF_HIGH_SPEED))
    if_alias = _table_by_index(client.walk(OID_IF_ALIAS), len(OID_IF_ALIAS))

    lldp_loc_id = _table_by_index(client.walk(OID_LLDP_LOC_PORT_ID), len(OID_LLDP_LOC_PORT_ID))
    lldp_loc_desc = _table_by_index(client.walk(OID_LLDP_LOC_PORT_DESC), len(OID_LLDP_LOC_PORT_DESC))
    rem_ch_sub = _table_by_index(client.walk(OID_LLDP_REM_CHASSIS_SUBTYPE), len(OID_LLDP_REM_CHASSIS_SUBTYPE))
    rem_ch_id = _table_by_index(client.walk(OID_LLDP_REM_CHASSIS_ID), len(OID_LLDP_REM_CHASSIS_ID))
    rem_pt_sub = _table_by_index(client.walk(OID_LLDP_REM_PORT_SUBTYPE), len(OID_LLDP_REM_PORT_SUBTYPE))
    rem_pt_id = _table_by_index(client.walk(OID_LLDP_REM_PORT_ID), len(OID_LLDP_REM_PORT_ID))
    rem_name = _table_by_index(client.walk(OID_LLDP_REM_SYS_NAME), len(OID_LLDP_REM_SYS_NAME))
    rem_man_rows = client.walk(OID_LLDP_REM_MAN_ADDR)

    rem_man_ip = {}
    base_len = len(OID_LLDP_REM_MAN_ADDR)
    for oid, _ in rem_man_rows:
        tail = oid[base_len:]
        if len(tail) >= 9 and tail[3] == 1 and tail[4] == 4:
            key3 = tail[:3]
            octets = tail[5:9]
            if all(0 <= b <= 255 for b in octets):
                ip_str = str(ipaddress.IPv4Address(bytes(octets)))
                if not ip_str.startswith(("0.", "127.", "169.254.")):
                    rem_man_ip.setdefault(key3, ip_str)

    ports = []
    first_phys_mac = ""
    if_idx_to_name = {}
    for idx_tuple in sorted(set(if_type) | set(if_descr) | set(if_name)):
        if len(idx_tuple) != 1:
            continue
        idx = idx_tuple[0]
        itype = if_type.get(idx_tuple)
        if itype not in _PHYSICAL_IF_TYPES:
            continue
        pname = _text(if_name.get(idx_tuple)) or _text(if_descr.get(idx_tuple)) or str(idx)
        pdescr = _text(if_descr.get(idx_tuple))
        pmac = _mac_from_bytes(if_mac.get(idx_tuple))
        if pmac and not first_phys_mac:
            first_phys_mac = pmac
        oper_up = if_oper.get(idx_tuple) == 1
        admin_up = if_admin.get(idx_tuple) != 2
        speed = _speed_label(if_high.get(idx_tuple), if_speed.get(idx_tuple)) if oper_up else ""
        alias = _text(if_alias.get(idx_tuple))
        if_idx_to_name[idx] = pname
        ports.append({
            "index": idx,
            "name": pname[:40],
            "descr": pdescr,
            "kind": _port_kind(pname, pdescr),
            "speed": speed,
            "oper_up": oper_up,
            "admin_up": admin_up,
            "alias": alias,
            "mac": pmac,
        })

    port_names_set = {p["name"] for p in ports}
    loc_port_name = {}
    for lp_tuple in set(lldp_loc_id) | set(lldp_loc_desc):
        if len(lp_tuple) != 1:
            continue
        lp_num = lp_tuple[0]
        cand_id = _text(lldp_loc_id.get(lp_tuple))
        cand_desc = _text(lldp_loc_desc.get(lp_tuple))
        if cand_id in port_names_set:
            loc_port_name[lp_num] = cand_id
        elif cand_desc in port_names_set:
            loc_port_name[lp_num] = cand_desc
        elif lp_num in if_idx_to_name:
            loc_port_name[lp_num] = if_idx_to_name[lp_num]
        else:
            loc_port_name[lp_num] = (cand_id or cand_desc or str(lp_num))[:40]

    neighbours = []
    rem_keys = sorted(set(rem_ch_id) | set(rem_name) | set(rem_pt_id))
    for rk in rem_keys:
        if len(rk) != 3:
            continue
        _, lp_num, _ = rk
        ch_sub = rem_ch_sub.get(rk)
        ch_raw = rem_ch_id.get(rk)
        n_mac = _mac_from_bytes(ch_raw) if ch_sub == 4 else ""
        n_ip = rem_man_ip.get(rk, "")
        n_name = _text(rem_name.get(rk))
        n_port = _lldp_port_text(rem_pt_sub.get(rk), rem_pt_id.get(rk))
        local_name = loc_port_name.get(lp_num) or if_idx_to_name.get(lp_num) or str(lp_num)
        if not (n_mac or n_ip or n_name):
            continue
        neighbours.append({
            "local_port": local_name,
            "mac": n_mac,
            "ip": n_ip,
            "name": n_name,
            "remote_port": n_port,
        })

    bridge_mac = _mac_from_bytes(sys_vals.get(OID_BRIDGE_MAC))
    lldp_mac = (_mac_from_bytes(sys_vals.get(OID_LLDP_LOC_CHASSIS_ID))
                if sys_vals.get(OID_LLDP_LOC_CHASSIS_SUBTYPE) == 4 else "")
    primary_mac = bridge_mac or lldp_mac or first_phys_mac

    vendor, device_kind = _vendor_of(sys_oid, sys_descr)
    name = sys_name or client.pinned_ip or target_label
    return {
        "target": target_label,
        "ip": client.pinned_ip,
        "mac": primary_mac,
        "name": name,
        "sys_descr": sys_descr,
        "vendor": vendor,
        "device_kind": device_kind,
        "uptime": _uptime_words(sys_uptime),
        "ports": ports,
        "neighbours": neighbours,
        "partial": bool(client.partial),
        "partial_reason": client.partial_reason or "",
    }


def device_key(dev):
    ident = dev.get("mac") or dev.get("ip") or dev.get("target") or "unknown"
    return f"snmp:device/{ident}"


def candidates(devices):
    rows, links, cables, facts, notes = [], {}, {}, [], []

    by_mac = {}
    by_ip = {}
    by_key = {}
    for dev in devices:
        k = device_key(dev)
        by_key[k] = dev
        if dev.get("mac"):
            by_mac[dev["mac"]] = k
        if dev.get("ip"):
            by_ip[dev["ip"]] = k

    for dev in devices:
        key = device_key(dev)
        name = dev["name"]
        hw_bits = [b for b in (dev["vendor"], dev["sys_descr"]) if b]
        if len(hw_bits) == 2 and hw_bits[1].lower().startswith(hw_bits[0].lower()):
            hw_bits = [hw_bits[1]]
        hw = review.clean(" · ".join(hw_bits))
        detail_bits = [
            hw,
            plural(len(dev["ports"]), "port") if dev["ports"] else "",
            dev["uptime"],
            "partial reading" if dev["partial"] else "",
        ]
        place_row = review.place(
            key, "SNMP devices", name, "network",
            f"{dev['device_kind'].capitalize() if dev['device_kind'] else 'SNMP device'} · from SNMP",
            ip=review.address(dev["ip"]), mac=dev["mac"], hw=hw,
            device=dev["device_kind"], detail=" · ".join(b for b in detail_bits if b),
        )
        if dev["partial"]:
            place_row["partial"] = True
            notes.append(f"The reading of {name} stopped at a safety limit and is partial. "
                         "Its ports and cables are kept as partial and nothing is marked gone.")
        rows.append(place_row)
        adds = {k2: v2 for k2, v2 in (("mac", dev["mac"]), ("hw", hw), ("device", dev["device_kind"])) if v2}
        if adds:
            facts.append(review.fact(f"snmp:fact/{key.split(':', 1)[1]}", "What SNMP adds", name, key, adds))

        peer_words = {}
        for nb in dev["neighbours"]:
            word = nb["name"] or nb["ip"] or nb["mac"]
            if word:
                peer_words.setdefault(nb["local_port"], [])
                if word not in peer_words[nb["local_port"]]:
                    peer_words[nb["local_port"]].append(word)

        ports_by_name = {p["name"]: p for p in dev["ports"]}
        for p in dev["ports"]:
            pname = p["name"]
            peer = ", ".join(peer_words.get(pname, ()))[:120]
            state_word = p["speed"] if p["oper_up"] else ("admin down" if not p["admin_up"] else "down")
            p_detail = " · ".join(b for b in (p["alias"], state_word, peer) if b)
            rows.append(review.port(
                f"snmp:port/{key.split(':', 1)[1]}/{pname}",
                f"Ports on {name}", pname, key,
                kind=p["kind"], speed=p["speed"], peer=peer, detail=p_detail,
            ))
            if peer or p["speed"]:
                facts.append(review.fact(
                    f"snmp:fact/port/{key.split(':', 1)[1]}/{pname}",
                    "What SNMP adds", f"{name} port {pname}", key,
                    {"peer": peer, "speed": p["speed"]}, port=pname,
                ))

        for nb in dev["neighbours"]:
            target_key = None
            peer_ref = None
            if nb["mac"] and nb["mac"] in by_mac:
                target_key = by_mac[nb["mac"]]
            elif nb["ip"] and nb["ip"] in by_ip:
                target_key = by_ip[nb["ip"]]
            elif nb["mac"] or nb["ip"]:
                ident = nb["mac"] or nb["ip"]
                target_key = f"snmp:peer/{ident}"
                peer_ref = {"mac": nb["mac"], "ip": nb["ip"]}
            else:
                continue

            if target_key == key:
                continue

            lp = nb["local_port"]
            rp = nb["remote_port"]
            local_p = ports_by_name.get(lp) or {}
            ckind = "fibre" if local_p.get("kind") in ("sfp", "sfp+") else "copper"
            cspeed = local_p.get("speed") or ""

            rpair = tuple(sorted((key, target_key)))
            if rpair not in links:
                rkey = "snmp:link/" + "~".join(k2.split(":", 1)[1] for k2 in rpair)
                rrow = review.route(rkey, "Links", key, target_key, f"LLDP on {lp}")
                if peer_ref is not None:
                    rrow["peer_ref"] = peer_ref
                links[rpair] = rrow

            if peer_ref is None:
                c_pair = tuple(sorted(((key, lp), (target_key, rp)), key=lambda x: x[0]))
                ck = (c_pair[0][0], c_pair[1][0], c_pair[0][1], c_pair[1][1])
                other_dev = by_key[target_key]
                is_partial = dev["partial"] or other_dev["partial"]
                if ck not in cables:
                    c_id = "~".join(f"{e[0].split(':', 1)[1]}/{e[1]}" for e in c_pair)
                    crow = review.cable(
                        f"snmp:cable/{c_id}", "Cables",
                        c_pair[0][0], c_pair[1][0],
                        source=KEY, by="SNMP",
                        a_port=c_pair[0][1], b_port=c_pair[1][1],
                        kind=ckind, speed=cspeed,
                    )
                    if is_partial:
                        crow["partial"] = True
                    cables[ck] = crow
            else:
                ck = (key, target_key, lp, rp)
                if ck not in cables:
                    c_id = f"{key.split(':', 1)[1]}/{lp}~{target_key.split(':', 1)[1]}" + (f"/{rp}" if rp else "")
                    crow = review.cable(
                        f"snmp:cable/{c_id}", "Cables",
                        key, target_key,
                        source=KEY, by="SNMP",
                        a_port=lp, b_port=rp,
                        kind=ckind, speed=cspeed,
                    )
                    crow["peer_ref"] = peer_ref
                    if dev["partial"]:
                        crow["partial"] = True
                    cables[ck] = crow

    return rows + list(links.values()) + list(cables.values()) + facts, notes



def _creds_ready(creds):
    version, user, auth_proto, auth_pass, priv_proto, priv_pass, community = (list(creds) + [""] * 7)[:7]
    ver = (version or "v3").strip().lower()
    if ver == "v2c":
        return bool(community)
    priv = (priv_proto or "aes128").strip().lower()
    return bool(user and auth_pass and (priv == "none" or priv_pass))


SYSTEM = {
    "key": KEY,
    "name": "SNMP",
    "about": "Switches, routers, NAS and UPS devices without a controller. Reads identity, physical ports and LLDP neighbours.",
    "credential": "Create a read-only SNMPv3 user with SHA-256 authentication and AES-128 privacy where the device supports it. "
                  "SNMPv2c sends its community string in clear text on the wire. Only the addresses listed here are asked.",
    "fields": (
        ("ATLAS_SNMP_TARGETS", "Devices", "10.0.10.2, 10.0.10.3:161", "targets"),
        ("ATLAS_SNMP_VERSION", "Version", "", "select", (
            ("v3", "SNMPv3 (recommended)"),
            ("v2c", "SNMPv2c (clear-text community)"),
        )),
        ("ATLAS_SNMP_USER", "User", "atlas-read", "text"),
        ("ATLAS_SNMP_AUTH_PROTO", "Authentication", "", "select", (
            ("sha256", "SHA-256 (recommended)"),
            ("sha1", "SHA-1"),
        )),
        ("ATLAS_SNMP_AUTH_PASS", "Auth passphrase", "", "secret"),
        ("ATLAS_SNMP_PRIV_PROTO", "Privacy", "", "select", (
            ("aes128", "AES-128 (recommended)"),
            ("none", "None (readings cross the network in clear)"),
        )),
        ("ATLAS_SNMP_PRIV_PASS", "Privacy passphrase", "", "secret"),
        ("ATLAS_SNMP_COMMUNITY", "Community (v2c only)", "", "secret"),
    ),
    "ready": _creds_ready,
}


def _check_allowed():
    if settings.snmp_locked():
        raise Refused("SNMP is locked off by ATLAS_SNMP=0 in the deployment.")
    if demofigures.enabled() or settings.bundled_shown():
        raise Refused("The demo never sends SNMP packets.")


def _client_kwargs(creds):
    version, user, auth_proto, auth_pass, priv_proto, priv_pass, community = (list(creds) + [""] * 7)[:7]
    ver = (version or "v3").strip().lower()
    if ver == "v2c":
        return {"version": "v2c", "community": community}
    ap = (auth_proto or "sha256").strip().lower()
    pp = (priv_proto or "aes128").strip().lower()
    return {
        "version": "v3",
        "v3": snmp_wire.V3Credentials(
            user=user, auth_proto=ap if ap in ("sha256", "sha1") else "sha256",
            auth_pass=auth_pass, priv_proto=pp if pp in ("aes128", "none") else "aes128",
            priv_pass=priv_pass if pp != "none" else "",
        ),
    }


def target_label(host, port):
    return f"{host}:{port}" if port != 161 else host


def read_targets(targets_raw, creds, *, budget_s=SURVEY_BUDGET_S, targets=None,
                 skip_check=None, on_outcome=None):
    _check_allowed()
    if targets is None:
        try:
            targets = integrations.parse_snmp_targets(targets_raw)
        except ValueError as e:
            raise Refused(str(e)) from None
    if not targets:
        raise Refused("No SNMP devices are listed to ask.")

    ckw = _client_kwargs(creds)
    deadline = time.monotonic() + float(budget_s)
    devices, outcomes = [], []

    for host, port in targets:
        lbl = target_label(host, port)
        if time.monotonic() >= deadline:
            row = {"target": lbl, "host": host, "port": port, "status": "skipped",
                   "key": "", "error": "Time budget reached before this device was asked."}
            outcomes.append(row)
            if on_outcome:
                on_outcome(row)
            continue

        if skip_check and skip_check(host, port):
            row = {"target": lbl, "host": host, "port": port, "status": "held",
                   "key": "", "error": "Credential was refused; waiting for settings to be saved or the hourly retry."}
            outcomes.append(row)
            if on_outcome:
                on_outcome(row)
            continue

        rem = max(0.5, min(snmp_wire.PER_DEVICE_BUDGET_S, deadline - time.monotonic()))
        try:
            with snmp_wire.SnmpClient(
                host, port,
                timeout=snmp_wire.PER_PACKET_TIMEOUT_S,
                retries=snmp_wire.RETRIES,
                budget=rem,
                **ckw,
            ) as client:
                dev = read_device(client, lbl)
        except CredentialRefused as e:
            row = {"target": lbl, "host": host, "port": port, "status": "refused",
                   "key": "", "error": str(e)}
        except (snmp_wire.SnmpTimeout, snmp_wire.SnmpRefusedAddress,
                snmp_wire.SnmpMalformed, snmp_wire.SnmpError) as e:
            row = {"target": lbl, "host": host, "port": port, "status": "silent",
                   "key": "", "error": str(e)}
        except Exception as e:
            row = {"target": lbl, "host": host, "port": port, "status": "silent",
                   "key": "", "error": f"Its answer could not be read ({type(e).__name__})."}
        else:
            devices.append(dev)
            status = "partial" if dev["partial"] else "answered"
            row = {"target": lbl, "host": host, "port": port, "status": status,
                   "key": device_key(dev), "error": ""}
        outcomes.append(row)
        if on_outcome:
            on_outcome(row)
    return devices, outcomes


def probe(targets_raw, creds, verify=True):
    devices, outcomes = read_targets(targets_raw, creds, budget_s=SURVEY_BUDGET_S)
    by_target = {d["target"]: d for d in devices}
    ok_parts, fail_parts = [], []
    for o in outcomes:
        if o["status"] in ("answered", "partial"):
            d = by_target[o["target"]]
            bits = [plural(len(d["ports"]), "port")]
            if d["neighbours"]:
                bits.append(f"{len(d['neighbours'])} LLDP")
            if d["uptime"]:
                bits.append(d["uptime"])
            if d["partial"]:
                bits.append("partial")
            ok_parts.append(f"{d['name']} ({', '.join(bits)})")
        else:
            fail_parts.append(f"{o['target']}: {o['error']}")
    if not ok_parts:
        if outcomes and all(o["status"] == "refused" for o in outcomes):
            raise CredentialRefused("; ".join(fail_parts))
        raise Refused("; ".join(fail_parts) if fail_parts else "No SNMP device answered.")
    head = f"{len(ok_parts)} of {len(outcomes)} answered: " + "; ".join(ok_parts)
    if fail_parts:
        return head + ". Did not answer: " + "; ".join(fail_parts)
    return head + "."


def survey(targets_raw, creds, verify=True):
    devices, outcomes = read_targets(targets_raw, creds, budget_s=SURVEY_BUDGET_S)
    fail_notes = [f"{o['target']}: {o['error']}" for o in outcomes if o["status"] not in ("answered", "partial")]
    if not devices:
        if outcomes and all(o["status"] == "refused" for o in outcomes):
            raise CredentialRefused("; ".join(fail_notes))
        raise Refused("; ".join(fail_notes) if fail_notes else "No SNMP device answered.")
    rows, notes = candidates(devices)
    return rows, notes + fail_notes

