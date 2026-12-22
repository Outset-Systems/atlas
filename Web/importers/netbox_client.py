from urllib.parse import urlsplit

USER_AGENT = "atlas-netbox/1.0"
MAX_PAGES = 5000


class NetBoxError(RuntimeError):

    def __init__(self, message, status=None):
        super().__init__(message)
        self.status = status


class NetBoxClient:

    def __init__(self, url, token, timeout=20, verify=True):
        self.base = url.rstrip("/")
        self.token = token
        self.timeout = timeout
        self.verify = verify

    def _get(self, path, params=None):
        import requests
        scheme = "Bearer" if self.token.startswith("nbt_") else "Token"
        try:
            r = requests.get(
                self.base + path,
                params=params or {},
                headers={"Authorization": f"{scheme} {self.token}", "User-Agent": USER_AGENT},
                timeout=self.timeout,
                verify=self.verify,
                allow_redirects=False,
            )
        except requests.RequestException as e:
            raise NetBoxError(f"GET {path}: {e}") from e
        if r.status_code != 200:
            raise NetBoxError(f"GET {path}: HTTP {r.status_code} — {r.text[:200]}",
                              status=r.status_code)
        try:
            return r.json()
        except ValueError as e:
            raise NetBoxError(f"GET {path}: not JSON") from e

    def paged(self, path, params=None):
        params = dict(params or {}, limit=200)
        page = self._get(path, params)
        read = 1
        while True:
            if not isinstance(page, dict) or "results" not in page:
                raise NetBoxError(f"GET {path}: unexpected shape")
            yield from page["results"]
            nxt = page.get("next")
            if not nxt:
                return
            if read >= MAX_PAGES:
                raise NetBoxError(f"GET {path}: more than {MAX_PAGES} pages")
            page = self._get(self._next_path(path, nxt))
            read += 1

    def _next_path(self, path, nxt):
        parts = urlsplit(nxt) if isinstance(nxt, str) else None
        if parts is None or not parts.path.startswith("/"):
            raise NetBoxError(f"GET {path}: a next link that is not a path")
        ours = urlsplit(self.base).path
        there = parts.path
        if ours and there.startswith(ours + "/"):
            there = there[len(ours):]
        return f"{there}?{parts.query}"


def fetch_snapshot(client, netbox_site=None):
    f = {"site": netbox_site} if netbox_site else {}
    return {
        "vlans": list(client.paged("/api/ipam/vlans/", f)),
        "prefixes": list(client.paged("/api/ipam/prefixes/", f)),
        "devices": list(client.paged("/api/dcim/devices/", f)),
        "vms": list(client.paged("/api/virtualization/virtual-machines/", f)),
    }
