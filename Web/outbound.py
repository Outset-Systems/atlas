import json
import urllib.request


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


NO_REDIRECT_OPENER = urllib.request.build_opener(_NoRedirect)


def get_json_bounded(url, *, max_bytes, timeout, user_agent, data=None, headers=None,
                     too_large=None):
    req = urllib.request.Request(url, data=data, headers={
        "User-Agent": user_agent,
        "Accept": "application/json",
        **(headers or {}),
    })
    with NO_REDIRECT_OPENER.open(req, timeout=timeout) as resp:
        blob = resp.read(max_bytes + 1)
    if len(blob) > max_bytes:
        raise too_large if too_large is not None else ValueError("the answer was too large")
    return json.loads(blob.decode("utf-8"))
