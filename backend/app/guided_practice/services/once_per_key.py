"""The same thing is made once, however many requests ask for it at a time (data-model §5)."""

import threading
from collections.abc import Callable, Hashable
from typing import TypeVar

_Made = TypeVar("_Made")


class OncePerKey:
    """In-process locks, one per key. Requests for different keys never wait for each other."""

    def __init__(self) -> None:
        self._locks: dict[Hashable, threading.Lock] = {}
        self._guard = threading.Lock()

    def run(
        self, key: Hashable, read: Callable[[], _Made | None], make: Callable[[], _Made]
    ) -> _Made:
        """What `read` finds saved, or else what `make` makes and saves.

        A second caller waits for the first and then reads its result. If the first one failed,
        there is nothing to read, so the second tries itself.
        """
        with self._lock_for(key):
            saved = read()
            return make() if saved is None else saved

    def _lock_for(self, key: Hashable) -> threading.Lock:
        with self._guard:
            return self._locks.setdefault(key, threading.Lock())
