"""GuidedPractice: the steps of a guided conversation that need no model."""

from collections.abc import Callable
from datetime import datetime

from app.guided_practice.services.state import PracticeState
from app.guided_practice.services.storage import GuidedStorage, JoinedMessage


class GuidedPractice:
    def __init__(self, storage: GuidedStorage, clock: Callable[[], datetime]) -> None:
        self._storage = storage
        self._clock = clock

    def read(self, conversation_id: int) -> PracticeState:
        """The state as it is. Changes nothing."""
        return self.read_after(conversation_id, joined=None)

    def read_after(self, conversation_id: int, joined: JoinedMessage | None) -> PracticeState:
        """The state, with the message that this request added to the conversation, if any."""
        return PracticeState(self._storage.read_state(conversation_id), self._clock(), joined)

    def resume(self, conversation_id: int) -> PracticeState:
        """The state for a page that opens: a redo that was not completed is gone (FR-067)."""
        self._storage.drop_unfinished_redo(conversation_id)
        return self.read(conversation_id)

    def continue_as_said(self, conversation_id: int, attempt_id: str) -> PracticeState:
        """The attempt joins without its goal being met. Nothing happens while it is checked."""
        joined = self._storage.join_as_said(conversation_id, attempt_id)
        return self.read_after(conversation_id, joined)

    def drop_attempt(self, conversation_id: int, attempt_id: str) -> PracticeState:
        """Try again and Cancel, in any state."""
        self._storage.delete_attempt(conversation_id, attempt_id)
        return self.read(conversation_id)
