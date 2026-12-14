import datetime as dt
import time

import demofigures
import settings
import threats


def enabled():
    return demofigures.enabled() and not settings.STARTER


def _stamp(now, days_ago, hours=0):
    t = now - days_ago * 86400 - hours * 3600
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))


def _day(now, days_ago):
    return (dt.datetime.fromtimestamp(now, dt.timezone.utc).date() - dt.timedelta(days=days_ago)).isoformat()


_HOSTS = [
    ("web-box", "linux", "Ubuntu 24.04 LTS", "Ubuntu:24.04", 1012, 0, 0),
    ("files", "linux", "Debian GNU/Linux 12", "Debian:12", 734, 0, 0),
    ("wiki", "linux", "Debian GNU/Linux 12", "Debian:12", 611, 0, 0),
    ("bookings", "linux", "Debian GNU/Linux 12", "Debian:12", 598, 0, 0),
    ("status", "linux", "Debian GNU/Linux 12", "Debian:12", 640, 0, 0),
    ("automation", "linux", "Debian GNU/Linux 12", "Debian:12", 702, 0, 0),
    ("mini-a", "linux", "Debian GNU/Linux 12", "Debian:12", 880, 0, 0),
    ("mini-b", "linux", "Debian GNU/Linux 12", "Debian:12", 861, 0, 0),
    ("backup-box", "linux", "Debian GNU/Linux 12", "Debian:12", 512, 5, 0),
    ("laser-pc", "windows", "Windows 10 Pro 22H2", None, 0, 0, 2),
    ("staff-laptop-1", "windows", "Windows 11 Pro 24H2", None, 0, 0, 1),
    ("staff-laptop-2", "windows", "Windows 11 Pro 24H2", None, 0, 1, 0),
]


def _findings(year):
    c = lambda n: f"CVE-{year}-{n}"
    return [
        ("web-box", c(91204), "sudo", "1.9.15p5-3ubuntu5", "1.9.15p5-3ubuntu5.24.04.1", "high", 8.8,
         "sudo: a local user can leave a chroot", 6, None),
        ("web-box", c(91377), "openssl", "3.0.13-0ubuntu3.4", "3.0.13-0ubuntu3.5", "medium", 5.9,
         "openssl: a crafted certificate can stall a handshake", 12, None),
        ("web-box", c(90882), "linux", "6.8.0-49.49", "6.8.0-51.52", "high", 7.8,
         "linux: a use-after-free in the network scheduler", 9, None),
        ("web-box", c(90883), "linux", "6.8.0-49.49", "6.8.0-50.51", "medium", 5.5,
         "linux: a memory leak in a USB driver", 9, None),
        ("files", c(90415), "samba", "2:4.17.12+dfsg-0+deb12u1", "2:4.17.12+dfsg-0+deb12u2", "high", 8.1,
         "samba: a signed request can be replayed", 18, None),
        ("files", c(90977), "curl", "7.88.1-10+deb12u8", "7.88.1-10+deb12u9", "medium", 6.5,
         "curl: a redirect can leak a header", 16, 5),
        ("wiki", c(90233), "php8.2", "8.2.24-1~deb12u1", "8.2.26-1~deb12u1", "medium", 6.1,
         "php: a crafted form can read past a buffer", 25, None),
        ("automation", c(90761), "python3.11", "3.11.2-6+deb12u3", "3.11.2-6+deb12u4", "low", 3.7,
         "python: a slow path in the email parser", 20, None),
        ("mini-b", c(91050), "qemu-system-x86", "1:7.2+dfsg-7+deb12u7", "1:7.2+dfsg-7+deb12u8", "medium", 6.0,
         "qemu: a guest can crash its virtual disk", 4, None),
        ("bookings", c(90544), "nginx", "1.22.1-9", "1.22.1-9+deb12u1", "medium", 5.3,
         "nginx: a crafted header can exhaust a worker", 14, 2),
        ("laser-pc", c(91118), "2026-12 Cumulative Update for Windows 10 22H2 (KB5049981)", None, "KB5049981",
         "critical", None, "2026-12 Cumulative Update for Windows 10 22H2 (KB5049981)", 3, None),
        ("laser-pc", c(91119), "2026-12 Cumulative Update for Windows 10 22H2 (KB5049981)", None, "KB5049981",
         "high", None, "2026-12 Cumulative Update for Windows 10 22H2 (KB5049981)", 3, None),
        ("staff-laptop-1", c(90611), "2026-11 Cumulative Update for Windows 11 24H2 (KB5046617)", None,
         "KB5046617", "high", None, "2026-11 Cumulative Update for Windows 11 24H2 (KB5046617)", 21, 8),
    ]


def rows(now=None):
    now = now or time.time()
    year = time.gmtime(now).tm_year
    hosts, ids = [], {}
    for i, (name, platform, system, eco, packages, ago, routine) in enumerate(_HOSTS, start=1):
        ids[name] = i
        reported = _stamp(now, ago, hours=3)
        hosts.append({"id": i, "hostname": name, "platform": platform, "os_name": system, "ecosystem": eco,
                      "reported_at": reported, "packages": packages, "matched_at": reported,
                      "unfixed": 0, "routine": routine,
                      "unread": '{"linux": {"count": 214, "more": false}}' if name == "web-box" else None})
    findings = []
    for n, (name, vid, pkg, inst, fixed, sev, cvss, title, seen, closed) in enumerate(_findings(year), start=1):
        findings.append({"id": n, "host_id": ids[name], "vuln_id": vid, "package": pkg, "installed": inst,
                         "fixed": fixed, "severity": sev, "cvss": cvss, "title": title,
                         "advisory": fixed if platform_of(name) == "windows" else "",
                         "first_seen": _stamp(now, seen), "last_seen": _stamp(now, closed or 0),
                         "closed_at": _stamp(now, closed) if closed else None})
    accs = [{"id": 1, "host_id": ids["automation"], "vuln_id": f"CVE-{year}-90761",
             "reason": "Only reads the workshop's sensors, from inside; its replacement goes in next month.",
             "created_at": _stamp(now, 11), "expires_at": _day(now, -30), "actor": "the treasurer"}]
    kev = {f"CVE-{year}-91204": {"cve": f"CVE-{year}-91204", "date_added": _day(now, 4),
                                  "name": "Sudo chroot escape", "due": _day(now, -17)}}
    feeds = {"kev_at": _stamp(now, 0, hours=2), "kev_count": 1487, "osv_at": _stamp(now, 0, hours=3),
             "error": "", "worked_at": _stamp(now, 0, hours=3)}
    return hosts, findings, accs, kev, feeds


def platform_of(name):
    return next(h[1] for h in _HOSTS if h[0] == name)


def overview(window=threats.DEFAULT_WINDOW, index=None, now=None, places=None):
    if window not in threats.WINDOWS:
        raise threats.Refused(f"window is one of {', '.join(f'{w}d' for w in threats.WINDOWS)}", 422)
    body = threats.shape(*rows(now), window, index=index, now=now, on=True, places=places)
    body["demo"] = True
    return body
