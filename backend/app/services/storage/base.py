from abc import ABC, abstractmethod
from collections.abc import Callable, Mapping
from contextlib import AbstractContextManager
from dataclasses import dataclass, field
from datetime import datetime

from app.conversation_levels import DEFAULT_CONVERSATION_LEVEL
from app.services.llm.catalog import DEFAULT_PROVIDER_ID
from app.services.llm.selection_types import DEFAULT_EFFORT

DEFAULT_SUMMARY_LANGUAGE = "conversation"
"""A summary opens in the conversation's own language until the learner picks English."""


@dataclass(frozen=True)
class ConversationRecord:
    id: int
    scenario_id: str
    scenario_title: str
    target_language: str
    native_language: str
    status: str
    started_at: datetime
    ended_at: datetime | None
    llm_model: str
    custom_prompt: str | None = None
    is_guided: bool = False


@dataclass(frozen=True)
class MessageRecord:
    id: int
    conversation_id: int
    role: str
    content: str
    input_source: str | None
    created_at: datetime
    tts_audio_path: str | None
    transcription_confidence: float | None = None
    is_low_confidence: bool | None = None


@dataclass(frozen=True)
class LearnerMessageDraft:
    """A learner message that is not saved yet. The role is always the learner's."""

    content: str
    input_source: str
    transcription_confidence: float | None
    is_low_confidence: bool | None


@dataclass(frozen=True)
class ReplacedExchange:
    """What a redo did: the message it saved, and the ids it withdrew, oldest first."""

    message: MessageRecord
    withdrawn_message_ids: tuple[int, ...]


class ConversationEndedError(Exception):
    """An ended conversation cannot be changed. Start a new one to go on practising."""


class NotLatestMessageError(Exception):
    """Only the learner's latest message of a conversation can be replaced."""


@dataclass(frozen=True)
class LearningToolResultRecord:
    id: int
    message_id: int
    tool_type: str
    input_selection: str | None
    result: str
    created_at: datetime


@dataclass(frozen=True)
class VocabularyItemRecord:
    id: int
    word: str
    translation: str
    target_language: str
    native_language: str
    source_conversation_id: int | None
    saved_at: datetime
    already_saved: bool = False


@dataclass(frozen=True)
class AppSettingsRecord:
    llm_model: str
    target_language: str
    native_language: str
    suggestion_count: int
    whisper_model: str
    updated_at: datetime
    correction_mode: str = "off"
    llm_provider: str = DEFAULT_PROVIDER_ID
    llm_effort: str = DEFAULT_EFFORT
    conversation_level: str = DEFAULT_CONVERSATION_LEVEL.value
    summary_language: str = DEFAULT_SUMMARY_LANGUAGE
    review_before_sending: bool = True
    voice_choices: Mapping[str, str] = field(default_factory=dict)
    """The learner's explicit voice per practice-language code. No entry means the default."""


class StorageProvider(ABC):
    @abstractmethod
    def create_conversation(
        self,
        scenario_id: str,
        scenario_title: str,
        target_language: str,
        native_language: str,
        llm_model: str,
        custom_prompt: str | None = None,
        is_guided: bool = False,
    ) -> ConversationRecord:
        """Create and return a new active conversation."""
        ...

    @abstractmethod
    def complete_conversation(self, conversation_id: int) -> ConversationRecord:
        """Mark conversation as completed, set ended_at to now."""
        ...

    @abstractmethod
    def get_conversation(self, conversation_id: int) -> ConversationRecord | None:
        """Return conversation by id, or None if not found."""
        ...

    @abstractmethod
    def list_conversations(self) -> list[ConversationRecord]:
        """Return all conversations, most recent first."""
        ...

    @abstractmethod
    def save_message(
        self,
        conversation_id: int,
        role: str,
        content: str,
        input_source: str | None = None,
        transcription_confidence: float | None = None,
        is_low_confidence: bool | None = None,
    ) -> MessageRecord:
        """Persist a message and return the saved record."""
        ...

    @abstractmethod
    def get_messages(self, conversation_id: int) -> list[MessageRecord]:
        """Return all messages for a conversation ordered by created_at asc."""
        ...

    @abstractmethod
    def get_message(self, message_id: int) -> MessageRecord | None:
        """Return a single message by id, or None if not found."""
        ...

    @abstractmethod
    def replace_latest_exchange(
        self,
        conversation_id: int,
        replaced_id: int,
        new: LearnerMessageDraft,
        alongside: Callable[[int], None] | None = None,
    ) -> ReplacedExchange:
        """Save `new` in place of the learner's latest message and everything after it.

        `alongside` gets the new message's id while both messages exist. What it writes on the
        same database session, without committing, is saved or undone together with the exchange.
        Raises ConversationEndedError or NotLatestMessageError, and then changes nothing.
        """
        ...

    @abstractmethod
    def save_reply_to(self, message_id: int, content: str) -> MessageRecord | None:
        """Save the partner's reply, or nothing (None) if that message is no longer the last."""
        ...

    @abstractmethod
    def save_opening(self, conversation_id: int, content: str) -> MessageRecord | None:
        """Save the partner's first line, or nothing (None) if it comes too late.

        That is once the learner has spoken, or the conversation has ended or is gone.
        """
        ...

    @abstractmethod
    def set_tts_path(self, message_id: int, audio_path: str) -> MessageRecord | None:
        """Update tts_audio_path on a message record; None if the message is gone."""
        ...

    @abstractmethod
    def get_or_create_learning_result(
        self,
        message_id: int,
        tool_type: str,
        input_selection: str | None,
        compute: Callable[[], str],
    ) -> LearningToolResultRecord:
        """Return cached result if exists, otherwise call compute() and persist."""
        ...

    @abstractmethod
    def save_vocabulary_item(
        self,
        word: str,
        translation: str,
        target_language: str,
        native_language: str,
        source_conversation_id: int | None = None,
    ) -> VocabularyItemRecord:
        """Insert word if not exists (idempotent by word+target_language), return record."""
        ...

    @abstractmethod
    def list_vocabulary(self) -> list[VocabularyItemRecord]:
        """Return all vocabulary items, most recently saved first."""
        ...

    @abstractmethod
    def get_settings(self) -> AppSettingsRecord:
        """Return app settings, creating defaults if not yet persisted."""
        ...

    @abstractmethod
    def update_settings(self, **kwargs) -> AppSettingsRecord:
        """Update specified fields and return updated record."""
        ...

    @abstractmethod
    def save_voice_choice(self, target_language: str, voice_key: str) -> None:
        """Remember the learner's voice for one language (upsert)."""
        ...


StorageOpener = Callable[[], AbstractContextManager[StorageProvider]]
"""Opens storage for work that outlives its request, and closes it when that work ends."""
