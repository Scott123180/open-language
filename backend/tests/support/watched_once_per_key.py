"""An OncePerKey that tells a test when a request is really waiting for another one."""

import threading
from collections.abc import Hashable

from fastapi import FastAPI

from app.guided_practice.services.once_per_key import OncePerKey
from app.services.factory import get_guided_once_per_key


class _WatchedLock:
    def __init__(self, lock: threading.Lock, someone_waits: threading.Event) -> None:
        self._lock = lock
        self._someone_waits = someone_waits

    def __enter__(self) -> None:
        if not self._lock.acquire(blocking=False):
            self._someone_waits.set()
            self._lock.acquire()

    def __exit__(self, *_error) -> None:
        self._lock.release()


class WatchedOncePerKey(OncePerKey):
    def __init__(self) -> None:
        super().__init__()
        self.someone_waits = threading.Event()

    def _lock_for(self, key: Hashable) -> _WatchedLock:
        return _WatchedLock(super()._lock_for(key), self.someone_waits)


def watch_waiting(app: FastAPI) -> threading.Event:
    """Set once a request waits for the goal or hints that another request is making."""
    once = WatchedOncePerKey()
    app.dependency_overrides[get_guided_once_per_key] = lambda: once
    return once.someone_waits
