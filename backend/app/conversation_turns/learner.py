"""The learner's message: what a client sends, and how it is stored."""

from pydantic import BaseModel, Field

from app.config import get_settings
from app.services.storage.base import LearnerMessageDraft, MessageRecord, StorageProvider

USER_ROLE = "user"


class LearnerMessageRequest(BaseModel):
    content: str
    input_source: str = "keyboard"
    transcription_confidence: float | None = Field(None, ge=0.0, le=1.0)
    is_reviewed: bool = False
    """The learner saw this text before it was sent, so it is what they meant to say."""

    @property
    def spoken_confidence(self) -> float | None:
        """The value is client-supplied, so it counts only for spoken input."""
        if self.input_source != "voice":
            return None
        return self.transcription_confidence

    def as_draft(self) -> LearnerMessageDraft:
        """The message as it is stored, whether it is new or replaces another."""
        return LearnerMessageDraft(
            content=self.content,
            input_source=self.input_source,
            transcription_confidence=self.spoken_confidence,
            is_low_confidence=self._is_low_confidence(),
        )

    def _is_low_confidence(self) -> bool | None:
        """None means "no information" and is never gated (FR-010a); 0.0 is, unless reviewed."""
        confidence = self.spoken_confidence
        if confidence is None:
            return None
        return not self.is_reviewed and confidence < get_settings().low_confidence_threshold


def save_learner_message(
    storage: StorageProvider, conversation_id: int, req: LearnerMessageRequest
) -> MessageRecord:
    draft = req.as_draft()
    return storage.save_message(
        conversation_id=conversation_id,
        role=USER_ROLE,
        content=draft.content,
        input_source=draft.input_source,
        transcription_confidence=draft.transcription_confidence,
        is_low_confidence=draft.is_low_confidence,
    )
