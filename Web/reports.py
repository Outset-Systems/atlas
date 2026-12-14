import logging
import os

import accounts_report
import settings
import threats
import tripwires

log = logging.getLogger("atlas.web.reports")

REPORTS = {"security": "security-report.md"}


def _read_report(key):
    path = os.path.join(settings.REPORTS_DIR, REPORTS[key])
    try:
        with open(path, encoding="utf-8-sig") as fh:
            return fh.read(), os.path.getmtime(path)
    except OSError:
        return None, None


def _map():
    try:
        from context import atlas
        return atlas().dataset()[0]
    except Exception:
        return None


def _accounts(data, index, sign_ins):
    try:
        return accounts_report.section(data, sign_ins, index)
    except Exception as e:
        log.warning("security report: accounts not read: %s", e)
        return "## ACCOUNTS\n\n_The rosters could not be read just now: nothing is said of them._\n"


def _security_scroll(readings=None):
    readings = readings or {}
    body, _ = _read_report("security")
    data = _map()
    index = threats.node_index(data) if data else {}
    parts = [tripwires.report_section_now(data, readings.get("feed") or {}).rstrip(),
             threats.known_flaws_now(data, readings.get("apt_silent")).rstrip(),
             _accounts(data, index, readings.get("sign_ins")).rstrip(),
             (body or "_No security report has been delivered yet._").rstrip()]
    return "\n\n---\n\n".join(parts) + "\n"
