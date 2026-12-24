from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import TypeVar

from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models.app_settings import AppSettings
from app.models.conversation import Conversation, ConversationStatus
from app.models.learning_tool_result import LearningToolResult, ToolType
from app.models.message import InputSource, Message, MessageRole
from app.models.vocabulary_item import VocabularyItem
from app.models.voice_choice import VoiceChoice
from app.services.storage.base import (
    AppSettingsRecord,
    ConversationRecord,
    LearnerMessageDraft,
    LearningToolResultRecord,
    MessageRecord,
    ReplacedExchange,
    StorageProvider,
    VocabularyItemRecord,
)
from app.services.storage.exchanges import (
    insert_learner_message,
    insert_opening,
    insert_reply,
    is_last_before,
    withdraw_exchange,
)


def _conv_to_record(c: Conversation) -> ConversationRecord:
    return ConversationRecord(
        id=c.id,
        scenario_id=c.scenario_id,
        scenario_title=c.scenario_title,
        target_language=c.target_language,
        native_language=c.native_language,
        status=c.status.value,
        started_at=c.started_at,
        ended_at=c.ended_at,
        llm_model=c.llm_model,
        custom_prompt=c.custom_prompt,
        is_guided=c.is_guided,
    )


def _msg_to_record(m: Message) -> MessageRecord:
    return MessageRecord(
        id=m.id,
        conversation_id=m.conversation_id,
        role=m.role.value,
        content=m.content,
        input_source=m.input_source.value if m.input_source else None,
        created_at=m.created_at,
        tts_audio_path=m.tts_audio_path,
        transcription_confidence=m.transcription_confidence,
        is_low_confidence=m.is_low_confidence,
    )


def _tool_to_record(r: LearningToolResult) -> LearningToolResultRecord:
    return LearningToolResultRecord(
        id=r.id,
        message_id=r.message_id,
        tool_type=r.tool_type.value,
        input_selection=r.input_selection,
        result=r.result,
        created_at=r.created_at,
    )


def _vocab_to_record(v: VocabularyItem, *, already_saved: bool = False) -> VocabularyItemRecord:
    return VocabularyItemRecord(
        id=v.id,
        word=v.word,
        translation=v.translation,
        target_language=v.target_language,
        native_language=v.native_language,
        source_conversation_id=v.source_conversation_id,
        saved_at=v.saved_at,
        already_saved=already_saved,
    )


def _settings_to_record(s: AppSettings, voice_choices: dict[str, str]) -> AppSettingsRecord:
    return AppSettingsRecord(
        llm_model=s.llm_model,
        target_language=s.target_language,
        native_language=s.native_language,
        suggestion_count=s.suggestion_count,
        whisper_model=s.whisper_model,
        updated_at=s.updated_at,
        correction_mode=s.correction_mode,
        llm_provider=s.llm_provider,
        llm_effort=s.llm_effort,
        conversation_level=s.conversation_level,
        summary_language=s.summary_language,
        review_before_sending=s.review_before_sending,
        voice_choices=voice_choices,
    )


_Row = TypeVar("_Row", Conversation, Message)


class SQLiteStorageProvider(StorageProvider):
    def __init__(self, db: Session) -> None:
        self._db = db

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
        conversation = Conversation(
            scenario_id=scenario_id,
            scenario_title=scenario_title,
            target_language=target_language,
            native_language=native_language,
            llm_model=llm_model,
            custom_prompt=custom_prompt,
            is_guided=is_guided,
        )
        return _conv_to_record(self._stored(conversation))

    def complete_conversation(self, conversation_id: int) -> ConversationRecord:
        conv = self._db.get(Conversation, conversation_id)
        conv.status = ConversationStatus.COMPLETED
        conv.ended_at = datetime.now(UTC)
        self._db.commit()
        self._db.refresh(conv)
        return _conv_to_record(conv)

    def get_conversation(self, conversation_id: int) -> ConversationRecord | None:
        conv = self._db.get(Conversation, conversation_id)
        return _conv_to_record(conv) if conv else None

    def list_conversations(self) -> list[ConversationRecord]:
        rows = self._db.query(Conversation).order_by(Conversation.started_at.desc()).all()
        return [_conv_to_record(r) for r in rows]

    def save_message(
        self,
        conversation_id: int,
        role: str,
        content: str,
        input_source: str | None = None,
        transcription_confidence: float | None = None,
        is_low_confidence: bool | None = None,
    ) -> MessageRecord:
        message = Message(
            conversation_id=conversation_id,
            role=MessageRole(role),
            content=content,
            input_source=InputSource(input_source) if input_source else None,
            transcription_confidence=transcription_confidence,
            is_low_confidence=is_low_confidence,
        )
        return _msg_to_record(self._stored(message))

    def get_messages(self, conversation_id: int) -> list[MessageRecord]:
        rows = (
            self._db.query(Message)
            .filter(Message.conversation_id == conversation_id)
            .order_by(Message.created_at.asc())
            .all()
        )
        return [_msg_to_record(r) for r in rows]

    def get_message(self, message_id: int) -> MessageRecord | None:
        msg = self._db.get(Message, message_id)
        return _msg_to_record(msg) if msg else None

    def replace_latest_exchange(
        self,
        conversation_id: int,
        replaced_id: int,
        new: LearnerMessageDraft,
        alongside: Callable[[int], None] | None = None,
    ) -> ReplacedExchange:
        with self._undone_on_failure():
            message = insert_learner_message(self._db, conversation_id, new)
            if alongside is not None:
                alongside(message.id)
            withdrawn = withdraw_exchange(self._db, message, replaced_id)
            record = _msg_to_record(message)
            self._db.commit()
        return ReplacedExchange(record, withdrawn)

    def save_reply_to(self, message_id: int, content: str) -> MessageRecord | None:
        with self._undone_on_failure():
            reply = insert_reply(self._db, message_id, content)
            if reply is None or not is_last_before(self._db, message_id, reply):
                self._db.rollback()
                return None
            record = _msg_to_record(reply)
            self._db.commit()
        return record

    def save_opening(self, conversation_id: int, content: str) -> MessageRecord | None:
        with self._undone_on_failure():
            opening = insert_opening(self._db, conversation_id, content)
            if opening is None:
                self._db.rollback()
                return None
            record = _msg_to_record(opening)
            self._db.commit()
        return record

    def set_tts_path(self, message_id: int, audio_path: str) -> MessageRecord | None:
        # Not through a loaded object: another request may have withdrawn the message since.
        self._db.execute(
            update(Message).where(Message.id == message_id).values(tts_audio_path=audio_path),
            execution_options={"synchronize_session": False},
        )
        self._db.commit()
        return self.get_message(message_id)

    def get_or_create_learning_result(
        self,
        message_id: int,
        tool_type: str,
        input_selection: str | None,
        compute: Callable[[], str],
    ) -> LearningToolResultRecord:
        existing = (
            self._db.query(LearningToolResult)
            .filter(
                LearningToolResult.message_id == message_id,
                LearningToolResult.tool_type == ToolType(tool_type),
                LearningToolResult.input_selection == input_selection,
            )
            .first()
        )
        if existing:
            return _tool_to_record(existing)
        result_text = compute()
        row = LearningToolResult(
            message_id=message_id,
            tool_type=ToolType(tool_type),
            input_selection=input_selection,
            result=result_text,
            created_at=datetime.now(UTC),
        )
        self._db.add(row)
        self._db.commit()
        self._db.refresh(row)
        return _tool_to_record(row)

    def save_vocabulary_item(
        self,
        word: str,
        translation: str,
        target_language: str,
        native_language: str,
        source_conversation_id: int | None = None,
    ) -> VocabularyItemRecord:
        existing = (
            self._db.query(VocabularyItem)
            .filter(
                VocabularyItem.word == word,
                VocabularyItem.target_language == target_language,
            )
            .first()
        )
        if existing:
            existing.saved_at = datetime.now(UTC)
            if source_conversation_id is not None:
                existing.source_conversation_id = source_conversation_id
            self._db.commit()
            self._db.refresh(existing)
            return _vocab_to_record(existing, already_saved=True)
        item = VocabularyItem(
            word=word,
            translation=translation,
            target_language=target_language,
            native_language=native_language,
            source_conversation_id=source_conversation_id,
            saved_at=datetime.now(UTC),
        )
        self._db.add(item)
        self._db.commit()
        self._db.refresh(item)
        return _vocab_to_record(item)

    def list_vocabulary(self) -> list[VocabularyItemRecord]:
        rows = self._db.query(VocabularyItem).order_by(VocabularyItem.saved_at.desc()).all()
        return [_vocab_to_record(r) for r in rows]

    def get_settings(self) -> AppSettingsRecord:
        settings = self._db.get(AppSettings, 1)
        if settings is None:
            settings = AppSettings(
                id=1,
                updated_at=datetime.now(UTC),
            )
            self._db.add(settings)
            self._db.commit()
            self._db.refresh(settings)
        return _settings_to_record(settings, self._voice_choices())

    def update_settings(self, **kwargs) -> AppSettingsRecord:
        settings = self._db.get(AppSettings, 1)
        if settings is None:
            settings = AppSettings(id=1, updated_at=datetime.now(UTC))
            self._db.add(settings)
        for key, value in kwargs.items():
            setattr(settings, key, value)
        settings.updated_at = datetime.now(UTC)
        self._db.commit()
        self._db.refresh(settings)
        return _settings_to_record(settings, self._voice_choices())

    def save_voice_choice(self, target_language: str, voice_key: str) -> None:
        choice = self._db.get(VoiceChoice, target_language)
        if choice is None:
            choice = VoiceChoice(target_language=target_language)
            self._db.add(choice)
        choice.voice_key = voice_key
        self._db.commit()

    def _stored(self, row: _Row) -> _Row:
        self._db.add(row)
        self._db.commit()
        self._db.refresh(row)
        return row

    @contextmanager
    def _undone_on_failure(self) -> Iterator[None]:
        try:
            yield
        except Exception:
            self._db.rollback()
            raise

    def _voice_choices(self) -> dict[str, str]:
        return {c.target_language: c.voice_key for c in self._db.query(VoiceChoice).all()}
