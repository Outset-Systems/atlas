import json
import os
import threading
import time

from filelock import exclusive, lock_for


class CappedLog:

    def __init__(self, *, what, log, stamp_of, keep_days, max_rows, tail_bytes,
                 prune_every_s=3600, lock_wait_s=0.5, row_bytes=300):
        self.what = what
        self.log = log
        self.stamp_of = stamp_of
        self.keep_days = keep_days
        self.max_rows = max_rows
        self.tail_bytes = tail_bytes
        self.prune_every_s = prune_every_s
        self.lock_wait_s = lock_wait_s
        self.row_bytes = row_bytes
        self._pruned_at = {}
        self._pruned_lock = threading.Lock()

    def append(self, target, row):
        line = json.dumps(row, separators=(",", ":")) + "\n"
        with exclusive(lock_for(target), timeout=self.lock_wait_s):
            fresh = not os.path.exists(target)
            with open(target, "a", encoding="utf-8", newline="\n") as fh:
                fh.write(line)
            if fresh:
                try:
                    os.chmod(target, 0o600)
                except OSError:
                    pass
            try:
                self._prune_if_due(target)
            except Exception as e:
                self.log.warning("%s not pruned: %s", self.what, e.__class__.__name__)

    def prune(self, target, force=False):
        if os.path.exists(target):
            with exclusive(lock_for(target), timeout=self.lock_wait_s):
                self._prune_if_due(target, force=force)

    def _stamp(self, line):
        try:
            return float(self.stamp_of(json.loads(line)) or 0)
        except (ValueError, AttributeError, TypeError):
            return 0.0

    def _prune_if_due(self, target, force=False):
        now = time.time()
        with self._pruned_lock:
            if not force and now - self._pruned_at.get(target, 0) < self.prune_every_s:
                return
            self._pruned_at[target] = now
        cutoff = now - self.keep_days() * 86400
        if not force and not self._worth_pruning(target, cutoff):
            return
        with open(target, encoding="utf-8") as fh:
            lines = fh.readlines()
        kept = [ln for ln in lines if self._stamp(ln) >= cutoff][-self.max_rows:]
        if len(kept) == len(lines):
            return
        tmp = f"{target}.{os.getpid()}.tmp"
        try:
            with open(tmp, "w", encoding="utf-8", newline="\n") as fh:
                fh.writelines(kept)
            try:
                os.chmod(tmp, 0o600)
            except OSError:
                pass
            os.replace(tmp, target)
        except BaseException:
            try:
                os.remove(tmp)
            except OSError:
                pass
            raise
        self.log.info("%s pruned: %d of %d lines kept", self.what, len(kept), len(lines))

    def _worth_pruning(self, target, cutoff):
        try:
            if os.path.getsize(target) > self.max_rows * self.row_bytes:
                return True
            with open(target, encoding="utf-8") as fh:
                return self._stamp(fh.readline()) < cutoff
        except OSError:
            return False

    def newest_first(self, target):
        try:
            size = os.path.getsize(target)
            with open(target, "rb") as fh:
                if size > self.tail_bytes:
                    fh.seek(size - self.tail_bytes)
                    fh.readline()
                lines = fh.read().decode("utf-8", "replace").split("\n")
        except OSError:
            return
        for line in reversed(lines):
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if isinstance(row, dict):
                yield row
