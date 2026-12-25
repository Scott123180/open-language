"""GuidedPractice: the steps of a guided conversation that need no model."""

from collections.abc import Callable, Iterable
from datetime import datetime

from app.guided_practice.services.state import PracticeState
from app.guided_practice.services.storage import GuidedStorage, JoinedMessage


class GuidedPractice:
    def __init__(
        self,
        storage: GuidedStorage,
        clock: Callable[[], datetime],
        discard_speech: Callable[[Iterable[int]], None],
    ) -> None:
        self._storage = storage
        self._clock = clock
        self._discard_speech = discard_speech

    def read(self, conversation_id: int) -> PracticeState:
        """The state as it is. Changes nothing."""
        return self._state(conversation_id, joined=None)

    def finish_join(self, conversation_id: int, joined: JoinedMessage | None) -> PracticeState:
        """The state after an attempt has joined, or has not. A redo's old speech is deleted."""
        if joined is not None:
            self._discard_speech(joined.withdrawn_message_ids)
        return self._state(conversation_id, joined)

    def resume(self, conversation_id: int) -> PracticeState:
        """The state for a page that opens: a redo that was not completed is gone (FR-067)."""
        self._storage.drop_unfinished_redo(conversation_id)
        return self.read(conversation_id)

    def continue_as_said(self, conversation_id: int, attempt_id: str) -> PracticeState:
        """The attempt joins without its goal being met. Nothing happens while it is checked."""
        joined = self._storage.join_as_said(conversation_id, attempt_id)
        return self.finish_join(conversation_id, joined)

    def drop_attempt(self, conversation_id: int, attempt_id: str) -> PracticeState:
        """Try again and Cancel, in any state."""
        self._storage.delete_attempt(conversation_id, attempt_id)
        return self.read(conversation_id)

    def _state(self, conversation_id: int, joined: JoinedMessage | None) -> PracticeState:
        return PracticeState(self._storage.read_state(conversation_id), self._clock(), joined)
