from engines.base import _Adapter, log


class UpstreamAdapter(_Adapter):

    name = "upstream"

    def __init__(self, _given=None):
        self._data = None

    def use_map(self, data):
        self._data = data

    def _fetch(self):
        data = self._data
        if not isinstance(data, dict):
            return {"upstreams": {}}
        from upstreams import poller
        if poller.stale():
            try:
                poller.ask_round(data, budget=poller.INLINE_BUDGET)
            except Exception as e:
                log.warning("upstream: the inline round failed (%s)", type(e).__name__)
        return {"upstreams": poller.readings(data)}


def _upstream_adapter(_url=None):
    return UpstreamAdapter()
