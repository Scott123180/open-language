import enum
from datetime import UTC, datetime

from sqlalchemy import Boolean, DateTime, String, Text, text
from sqlalchemy import Enum as SAEnum
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class ConversationStatus(str, enum.Enum):
    ACTIVE = "active"
    COMPLETED = "completed"


class Conversation(Base):
    __tablename__ = "conversations"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    scenario_id: Mapped[str] = mapped_column(String(100), nullable=False)
    scenario_title: Mapped[str] = mapped_column(String(200), nullable=False)
    target_language: Mapped[str] = mapped_column(String(20), nullable=False)
    native_language: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[ConversationStatus] = mapped_column(
        SAEnum(ConversationStatus), nullable=False, default=ConversationStatus.ACTIVE
    )
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    llm_model: Mapped[str] = mapped_column(String(100), nullable=False)
    custom_prompt: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_guided: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("0")
    )
