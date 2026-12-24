"""CorrectionStorageProvider ABC and its transport value objects.

Its own abstraction rather than four more methods on the core StorageProvider,
so existing consumers are not made to depend on correction persistence (ISP).
"""

from abc import ABC, abstractmethod
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime


@dataclass(frozen=True)
class FeedbackDraft:
    """A note a strategy decided on, before it is persisted."""

    kind: str
    category: str | None
    error_fragment: str | None
    corrected_text: str | None
    explanation: str
    mode: str
    rank: int = 0


@dataclass(frozen=True)
class FeedbackRecord:
    """A persisted note, as the API and the client see it."""

    id: int
    message_id: int
    kind: str
    category: str | None
    error_fragment: str | None
    corrected_text: str | None
    explanation: str
    mode: str
    rank: int
    created_at: datetime


@dataclass(frozen=True)
class PauseCounters:
    """The stored part of the Strict pause."""

    consecutive_corrected_attempts: int
    awaiting_clarification: bool


@dataclass(frozen=True)
class PauseSnapshot(PauseCounters):
    """The Strict pause for one conversation. ``awaiting_retry`` is derived."""

    awaiting_retry: bool


class CorrectionStorageProvider(ABC):
    @abstractmethod
    def save_feedback(
        self, message_id: int, drafts: Sequence[FeedbackDraft]
    ) -> list[FeedbackRecord]:
        """Insert notes against a learner message. Insert-only; never updates."""
        ...

    @abstractmethod
    def list_feedback(self, conversation_id: int) -> list[FeedbackRecord]:
        """Return every note in the conversation, ordered by (message_id, rank)."""
        ...

    @abstractmethod
    def get_pause_state(self, conversation_id: int) -> PauseSnapshot:
        """Return the pause snapshot, zeroed when no row exists. Creates nothing."""
        ...

    @abstractmethod
    def set_pause_state(
        self, conversation_id: int, attempts: int, awaiting_clarification: bool
    ) -> PauseSnapshot:
        """Persist the pause counters, creating the row on first use."""
        ...

    @abstractmethod
    def save_pause_before(self, message_id: int, state: PauseCounters) -> None:
        """Remember the pause as it was just before this learner message."""
        ...

    @abstractmethod
    def get_pause_before(self, message_id: int) -> PauseCounters | None:
        """Return that pause, or None for a message from before it was remembered."""
        ...

    @abstractmethod
    def restore_pause_before(self, conversation_id: int, replaced_id: int, new_id: int) -> None:
        """Return the conversation to the pause before `replaced_id`, which is also `new_id`'s.

        A message with no saved pause restores to no tries and no repeat awaited. Never commits:
        it is part of the transaction that replaces the message (012 FR-025, FR-027).
        """
        ...
