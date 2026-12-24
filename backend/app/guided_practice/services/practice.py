"""GuidedPractice: the steps of a guided conversation, over its storage."""

from collections.abc import Callable
from datetime import datetime

from app.guided_practice.services.state import PracticeState
from app.guided_practice.services.storage import GuidedStorage


class GuidedPractice:
    def __init__(self, storage: GuidedStorage, clock: Callable[[], datetime]) -> None:
        self._storage = storage
        self._clock = clock

    def read(self, conversation_id: int) -> PracticeState:
        """The state as it is. Changes nothing."""
        return PracticeState(self._storage.read_state(conversation_id), self._clock())

    def resume(self, conversation_id: int) -> PracticeState:
        """The state for a page that opens: a redo that was not completed is gone (FR-067)."""
        self._storage.drop_unfinished_redo(conversation_id)
        return self.read(conversation_id)
