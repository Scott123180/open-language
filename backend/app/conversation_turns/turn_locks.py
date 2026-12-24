"""One streamed reply at a time per conversation (012 research R8, 007 research R12).

A second request while a reply is being produced is refused at once rather than queued, so a
double press can never produce two replies from one stale state.
"""

import threading


class HeldTurn:
    """A held conversation lock. Leaving the `with` block, even by an exception, releases it."""

    def __init__(self, lock: threading.Lock) -> None:
        self._lock = lock
        self._is_held = True

    def __enter__(self) -> "HeldTurn":
        return self

    def __exit__(self, *exc_info: object) -> None:
        self.release()

    def release(self) -> None:
        """Idempotent: a second release never frees a lock someone else now holds."""
        if self._is_held:
            self._is_held = False
            self._lock.release()


class TurnLocks:
    def __init__(self) -> None:
        self._locks: dict[int, threading.Lock] = {}
        self._guard = threading.Lock()

    def try_acquire(self, conversation_id: int) -> HeldTurn | None:
        """The conversation's lock, now held; or None when a reply is already in progress."""
        lock = self._lock_for(conversation_id)
        if not lock.acquire(blocking=False):
            return None
        return HeldTurn(lock)

    def is_held(self, conversation_id: int) -> bool:
        return self._lock_for(conversation_id).locked()

    def _lock_for(self, conversation_id: int) -> threading.Lock:
        with self._guard:
            return self._locks.setdefault(conversation_id, threading.Lock())
