import re

def _deb_part(a, b):
    def order(c):
        if c == "~":
            return -1
        if c.isalpha():
            return ord(c)
        return ord(c) + 256
    for i in range(max(len(a), len(b))):
        x = order(a[i]) if i < len(a) else 0
        y = order(b[i]) if i < len(b) else 0
        if x != y:
            return -1 if x < y else 1
    return 0


def _deb_upstream(a, b):
    import re as _re
    pa, pb = _re.findall(r"\D*|\d+", a), _re.findall(r"\D*|\d+", b)
    while pa or pb:
        x, y = (pa.pop(0) if pa else ""), (pb.pop(0) if pb else "")
        if x.isdigit() or y.isdigit():
            nx, ny = int(x or 0), int(y or 0)
            if nx != ny:
                return -1 if nx < ny else 1
        else:
            c = _deb_part(x, y)
            if c:
                return c
    return 0


def deb_compare(a, b):
    def split(v):
        v = str(v or "")
        epoch, _, rest = v.partition(":") if ":" in v else ("0", "", v)
        up, _, rev = rest.rpartition("-") if "-" in rest else (rest, "", "0")
        return int(epoch) if epoch.isdigit() else 0, up, rev
    ea, ua, ra = split(a)
    eb, ub, rb = split(b)
    if ea != eb:
        return -1 if ea < eb else 1
    return _deb_upstream(ua, ub) or _deb_upstream(ra, rb)


def one_version(versions, kernel=""):
    import functools
    vs = sorted(versions, key=functools.cmp_to_key(deb_compare))
    if len(vs) > 1 and kernel:
        abi = re.match(r"^(\d+\.\d+\.\d+-\d+)", kernel)
        running = [v for v in vs if abi and v.startswith(abi.group(1) + ".")]
        if running:
            return running[-1]
    return vs[-1]
