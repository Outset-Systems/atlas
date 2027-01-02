from engines.base import _TIMEOUT


class Redirected(RuntimeError):
    pass


def get(url, **kwargs):
    import requests

    kwargs.setdefault("timeout", _TIMEOUT)
    kwargs["allow_redirects"] = False
    resp = requests.get(url, **kwargs)
    if 300 <= resp.status_code < 400:
        raise Redirected("it answered with a redirect, which is not followed: "
                         "set its address to the final one")
    resp.raise_for_status()
    return resp
