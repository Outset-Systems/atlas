import os

from engines.static import StaticFileAdapter


class DemoFeedAdapter(StaticFileAdapter):

    name = "demo"

    def __init__(self, path, data_path, seeded=None):
        super().__init__(path)
        self.data_path = data_path
        self._seeded = seeded

    def _fetch(self):
        if self._seeded is not None:
            if self._seeded():
                return {}
        elif os.path.exists(self.data_path):
            return {}
        return super()._fetch()
