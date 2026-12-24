"""Reading guided rows as they are now, never as this session loaded them before (data-model §5).

A model call may lie between two reads of one request, and another request may have written since.
"""

from datetime import UTC
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.guided_practice.models import AttemptState, GoalStatus, GuidedAttempt, GuidedGoal
from app.guided_practice.models import GuidedSession as Counters
from app.guided_practice.services.storage import (
    AttemptRecord,
    GoalDetail,
    GoalHints,
    GoalRecord,
    HintWord,
)
from app.models.conversation import Conversation, ConversationStatus
from app.models.message import Message, MessageRole
from app.services.storage.base import LearnerMessageDraft

_FRESH = {"populate_existing": True}


def is_ended(db: Session, conversation_id: int) -> bool:
    status = db.scalar(select(Conversation.status).where(Conversation.id == conversation_id))
    return status != ConversationStatus.ACTIVE


def last_message_id(db: Session, conversation_id: int) -> int | None:
    return db.scalar(_newest_message(conversation_id))


def latest_learner_message_id(db: Session, conversation_id: int) -> int | None:
    return db.scalar(_newest_message(conversation_id).where(Message.role == MessageRole.USER))


def last_partner_line_id(db: Session, conversation_id: int) -> int | None:
    """The partner's line that waits for an answer; None if the learner spoke last."""
    last = last_message_id(db, conversation_id)
    return None if last == latest_learner_message_id(db, conversation_id) else last


def counters(db: Session, conversation_id: int) -> tuple[int, int]:
    """(state_number, round), both 0 before the first guided write."""
    row = db.execute(
        select(Counters.state_number, Counters.round).where(
            Counters.conversation_id == conversation_id
        )
    ).first()
    return (0, 0) if row is None else (row.state_number, row.round)


def goals(db: Session, conversation_id: int) -> tuple[GoalRecord, ...]:
    """Oldest first. Withdrawn goals are left out: nobody may see or count them (FR-021)."""
    rows = db.scalars(
        select(GuidedGoal)
        .where(GuidedGoal.conversation_id == conversation_id)
        .where(GuidedGoal.status != GoalStatus.WITHDRAWN.value)
        .order_by(GuidedGoal.id),
        execution_options=_FRESH,
    )
    return tuple(_goal_record(row) for row in rows)


def goal(db: Session, conversation_id: int, goal_id: int) -> GoalRecord | None:
    """One goal of that conversation, whatever became of it."""
    query = select(GuidedGoal).where(
        GuidedGoal.id == goal_id, GuidedGoal.conversation_id == conversation_id
    )
    row = db.scalar(query, execution_options=_FRESH)
    return None if row is None else _goal_record(row)


def pending_attempt(db: Session, conversation_id: int) -> AttemptRecord | None:
    query = select(GuidedAttempt).where(GuidedAttempt.conversation_id == conversation_id)
    row = db.scalar(query, execution_options=_FRESH)
    return None if row is None else _attempt_record(row)


def _newest_message(conversation_id: int):
    # By id, not by time: ids only grow, also through a redo (data-model §2).
    messages = select(Message.id).where(Message.conversation_id == conversation_id)
    return messages.order_by(Message.id.desc()).limit(1)


def _goal_record(row: GuidedGoal) -> GoalRecord:
    return GoalRecord(
        id=row.id,
        partner_message_id=row.partner_message_id,
        text=row.text,
        details=tuple(GoalDetail(**detail) for detail in row.details),
        status=GoalStatus(row.status),
        level=row.level,
        hints_opened=row.hints_opened,
        hints=_hints(row.hints),
        message_id=row.message_id,
    )


def _hints(saved: dict[str, Any] | None) -> GoalHints | None:
    if saved is None:
        return None
    words = tuple(HintWord(**word) for word in saved["words"])
    return GoalHints(words, saved["start"], saved["phrase"])


def _attempt_record(row: GuidedAttempt) -> AttemptRecord:
    return AttemptRecord(
        attempt_id=row.attempt_id,
        check_number=row.check_number,
        # SQLite gives the time back without its zone; it was stored in UTC.
        check_deadline=row.check_deadline.replace(tzinfo=UTC),
        goal_id=row.goal_id,
        message=_message_draft(row),
        state=AttemptState(row.state),
        missing=tuple(row.missing),
        provider_message=row.provider_message,
        replaces_message_id=row.replaces_message_id,
    )


def _message_draft(row: GuidedAttempt) -> LearnerMessageDraft:
    return LearnerMessageDraft(
        row.content, row.input_source, row.transcription_confidence, row.is_low_confidence
    )
