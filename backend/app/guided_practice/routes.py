"""/api/guided/{conversation_id}: goals and attempts of a guided conversation (contracts §4)."""

from fastapi import APIRouter, Depends, HTTPException

from app.guided_practice.responses import guided_state
from app.guided_practice.schemas import GuidedStateResponse
from app.guided_practice.services.practice import GuidedPractice
from app.services.factory import get_guided_practice, get_storage
from app.services.storage.base import StorageProvider

router = APIRouter(prefix="/api/guided/{conversation_id}", tags=["guided-practice"])

CONVERSATION_NOT_FOUND = "Conversation not found"


def _guided_id(conversation_id: int, storage: StorageProvider = Depends(get_storage)) -> int:
    """The id, if it names a guided conversation."""
    conversation = storage.get_conversation(conversation_id)
    if conversation is None or not conversation.is_guided:
        raise HTTPException(status_code=404, detail=CONVERSATION_NOT_FOUND)
    return conversation_id


@router.get("", response_model=GuidedStateResponse)
def read_state(
    guided_id: int = Depends(_guided_id),
    practice: GuidedPractice = Depends(get_guided_practice),
):
    return guided_state(practice.read(guided_id))


@router.post("/resume", response_model=GuidedStateResponse)
def resume(
    guided_id: int = Depends(_guided_id),
    practice: GuidedPractice = Depends(get_guided_practice),
):
    """Used once, when the page opens."""
    return guided_state(practice.resume(guided_id))
