"""The guided-practice tables (012 data-model §4 to §5.1). Every row goes with its conversation."""

import enum
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy import text as sql
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base

_CONVERSATION_ID = "conversations.id"
_MESSAGE_ID = "messages.id"
_CASCADE = "CASCADE"
_SET_NULL = "SET NULL"


class GoalStatus(str, enum.Enum):
    CURRENT = "current"
    MET = "met"
    CONTINUED = "continued"
    SWAPPED = "swapped"
    WITHDRAWN = "withdrawn"


class AttemptState(str, enum.Enum):
    CHECKING = "checking"
    MISSED = "missed"
    NATIVE = "native"
    FAILED = "failed"


class GuidedGoal(Base):
    """What the learner wants to say after one line of the partner's."""

    __tablename__ = "guided_goals"
    __table_args__ = (
        Index(
            "ix_guided_goals_one_current",
            "conversation_id",
            unique=True,
            sqlite_where=sql("status = 'current'"),
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    conversation_id: Mapped[int] = mapped_column(
        ForeignKey(_CONVERSATION_ID, ondelete=_CASCADE), nullable=False, index=True
    )
    partner_message_id: Mapped[int | None] = mapped_column(
        ForeignKey(_MESSAGE_ID, ondelete=_SET_NULL), nullable=True
    )
    text: Mapped[str] = mapped_column(Text, nullable=False)
    details: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False)
    status: Mapped[str] = mapped_column(String(10), nullable=False)
    level: Mapped[str] = mapped_column(String(12), nullable=False)
    hints_opened: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default=sql("0")
    )
    hints: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    message_id: Mapped[int | None] = mapped_column(
        ForeignKey(_MESSAGE_ID, ondelete=_SET_NULL), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class GuidedAttempt(Base):
    """The one attempt of a conversation that has not joined it."""

    __tablename__ = "guided_attempts"

    conversation_id: Mapped[int] = mapped_column(
        ForeignKey(_CONVERSATION_ID, ondelete=_CASCADE), primary_key=True
    )
    attempt_id: Mapped[str] = mapped_column(String(36), nullable=False)
    check_number: Mapped[int] = mapped_column(
        Integer, nullable=False, default=1, server_default=sql("1")
    )
    check_deadline: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    goal_id: Mapped[int] = mapped_column(
        ForeignKey("guided_goals.id", ondelete=_CASCADE), nullable=False
    )
    content: Mapped[str] = mapped_column(Text, nullable=False)
    input_source: Mapped[str] = mapped_column(String(10), nullable=False)
    transcription_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    is_low_confidence: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    state: Mapped[str] = mapped_column(String(10), nullable=False)
    missing: Mapped[list[int | str]] = mapped_column(
        JSON, nullable=False, default=list, server_default=sql("'[]'")
    )
    provider_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    replaces_message_id: Mapped[int | None] = mapped_column(
        ForeignKey(_MESSAGE_ID, ondelete=_CASCADE), nullable=True
    )


class GuidedSession(Base):
    """Two counters that only ever rise, so that an answer or a send can be seen to be old."""

    __tablename__ = "guided_sessions"

    conversation_id: Mapped[int] = mapped_column(
        ForeignKey(_CONVERSATION_ID, ondelete=_CASCADE), primary_key=True
    )
    state_number: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default=sql("0")
    )
    round: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default=sql("0"))
