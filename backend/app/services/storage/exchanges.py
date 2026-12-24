"""Saving a learner message or a reply, and withdrawing an exchange, without committing.

Each caller commits in a transaction of its own (012 research R7). An insert comes first and is
flushed: that takes SQLite's write lock, so the checks after it cannot be overtaken by another
request, and a message id is never used twice (research R3).
"""

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models.conversation import Conversation, ConversationStatus
from app.models.message import InputSource, Message, MessageRole
from app.services.storage.base import (
    ConversationEndedError,
    LearnerMessageDraft,
    NotLatestMessageError,
)


def insert_learner_message(
    db: Session, conversation_id: int, draft: LearnerMessageDraft
) -> Message:
    message = Message(
        conversation_id=conversation_id,
        role=MessageRole.USER,
        content=draft.content,
        input_source=InputSource(draft.input_source),
        transcription_confidence=draft.transcription_confidence,
        is_low_confidence=draft.is_low_confidence,
    )
    return _flushed(db, message)


def insert_reply(db: Session, message_id: int, content: str) -> Message | None:
    """The partner's reply in that message's conversation; None if the message is gone."""
    conversation_id = db.scalar(select(Message.conversation_id).where(Message.id == message_id))
    if conversation_id is None:
        return None
    reply = Message(conversation_id=conversation_id, role=MessageRole.ASSISTANT, content=content)
    return _flushed(db, reply)


def insert_opening(db: Session, conversation_id: int, content: str) -> Message | None:
    """The partner's first line; None if the chat has ended or the learner has spoken.

    The caller rolls back on None, as the line has been flushed by then.
    """
    if _status(db, conversation_id) is None:
        return None
    line = Message(conversation_id=conversation_id, role=MessageRole.ASSISTANT, content=content)
    opening = _flushed(db, line)
    is_active = _status(db, conversation_id) == ConversationStatus.ACTIVE
    return opening if is_active and _latest_learner_message_id(db, opening) is None else None


def withdraw_exchange(db: Session, new: Message, replaced_id: int) -> tuple[int, ...]:
    """Delete the learner's latest message before `new`, and all that followed it."""
    _require_active(db, new.conversation_id)
    if _latest_learner_message_id(db, new) != replaced_id:
        raise NotLatestMessageError("Only your latest message can be redone.")
    exchange = _ids_before(new).where(Message.id >= replaced_id).order_by(Message.id)
    withdrawn = tuple(db.scalars(exchange))
    db.execute(delete(Message).where(Message.id.in_(withdrawn)))
    return withdrawn


def is_last_before(db: Session, message_id: int, new: Message) -> bool:
    """Whether `new` directly follows that message in its conversation."""
    return db.scalar(_ids_before(new).order_by(Message.id.desc()).limit(1)) == message_id


def _flushed(db: Session, message: Message) -> Message:
    db.add(message)
    db.flush()
    db.refresh(message)
    return message


def _require_active(db: Session, conversation_id: int) -> None:
    if _status(db, conversation_id) != ConversationStatus.ACTIVE:
        raise ConversationEndedError("This conversation has ended.")


def _status(db: Session, conversation_id: int) -> ConversationStatus | None:
    # A column, not an object: the session may hold a copy loaded before another request's write.
    return db.scalar(select(Conversation.status).where(Conversation.id == conversation_id))


def _latest_learner_message_id(db: Session, new: Message) -> int | None:
    learners = _ids_before(new).where(Message.role == MessageRole.USER)
    return db.scalar(learners.order_by(Message.id.desc()).limit(1))


def _ids_before(new: Message):
    return select(Message.id).where(
        Message.conversation_id == new.conversation_id, Message.id < new.id
    )
