import os

import settings
import threats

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


def _security_scroll():
    body, _ = _read_report("security")
    return ((body or "_No security report has been delivered yet._").rstrip()
            + "\n\n---\n\n" + threats.known_flaws_now(_map()))
