"""/api/guided/{conversation_id}: goals and attempts of a guided conversation (contracts §4).

Handlers are plain functions: each runs on a worker thread to its end, also when the client has
gone, so a reopened chat finds the result.
"""

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse

from app.conversation_turns import TurnLocks
from app.guided_practice.responses import guided_state
from app.guided_practice.schemas import (
    AttemptRequest,
    GuidedStateResponse,
    OpenHintsRequest,
    SwapGoalRequest,
)
from app.guided_practice.services.answers import UnusableAnswerError
from app.guided_practice.services.attempts import GuidedAttempts, SentAttempt
from app.guided_practice.services.goals import GuidedGoals
from app.guided_practice.services.hints import GuidedHints
from app.guided_practice.services.phrase_speech import PhraseSpeech
from app.guided_practice.services.practice import GuidedPractice
from app.guided_practice.services.state import PracticeState
from app.guided_practice.services.storage import (
    AttemptPendingError,
    GoalNotFoundError,
    HintsClosedError,
    NoGoalToAnswerError,
    RoundChangedError,
)
from app.practice_languages import ConversationLanguages
from app.services.factory import (
    get_guided_attempts,
    get_guided_goals,
    get_guided_hints,
    get_guided_practice,
    get_phrase_speech,
    get_storage,
    get_turn_locks,
)
from app.services.storage.base import (
    ConversationEndedError,
    ConversationRecord,
    NotLatestMessageError,
    StorageProvider,
)

router = APIRouter(prefix="/api/guided/{conversation_id}", tags=["guided-practice"])

CONVERSATION_NOT_FOUND = "Conversation not found"
CONVERSATION_ENDED = "This conversation has ended."
REPLY_IN_PROGRESS = "A reply is still on its way. Wait for it to finish."
UNUSABLE_ANSWER = "The answer could not be used."
WAV_MEDIA_TYPE = "audio/wav"
COMPLETED_STATUS = "completed"
REFUSALS = (ConversationEndedError, NotLatestMessageError, NoGoalToAnswerError, RoundChangedError)


def _guided(
    conversation_id: int, storage: StorageProvider = Depends(get_storage)
) -> ConversationRecord:
    conversation = storage.get_conversation(conversation_id)
    if conversation is None or not conversation.is_guided:
        raise HTTPException(status_code=404, detail=CONVERSATION_NOT_FOUND)
    return conversation


def _open_guided(conversation: ConversationRecord = Depends(_guided)) -> ConversationRecord:
    if conversation.status == COMPLETED_STATUS:
        raise HTTPException(status_code=409, detail=CONVERSATION_ENDED)
    return conversation


def _languages_of(conversation: ConversationRecord) -> ConversationLanguages:
    return ConversationLanguages.of(conversation.target_language, conversation.native_language)


def _state_of(conversation: ConversationRecord, state: PracticeState) -> GuidedStateResponse:
    return guided_state(state, _languages_of(conversation))


@router.get("", response_model=GuidedStateResponse)
def read_state(
    conversation: ConversationRecord = Depends(_guided),
    practice: GuidedPractice = Depends(get_guided_practice),
):
    return _state_of(conversation, practice.read(conversation.id))


@router.post("/resume", response_model=GuidedStateResponse)
def resume(
    conversation: ConversationRecord = Depends(_guided),
    practice: GuidedPractice = Depends(get_guided_practice),
):
    """Used once, when the page opens."""
    return _state_of(conversation, practice.resume(conversation.id))


@router.post("/goal", response_model=GuidedStateResponse)
def prepare_goal(
    conversation: ConversationRecord = Depends(_open_guided),
    goals: GuidedGoals = Depends(get_guided_goals),
):
    """The goal for the partner's last line, made now if it has none yet."""
    try:
        return _state_of(conversation, goals.prepare(conversation.id))
    except UnusableAnswerError as exc:
        raise HTTPException(status_code=502, detail=UNUSABLE_ANSWER) from exc


@router.post("/goal/swap", response_model=GuidedStateResponse)
def swap_goal(
    req: SwapGoalRequest,
    conversation: ConversationRecord = Depends(_open_guided),
    goals: GuidedGoals = Depends(get_guided_goals),
):
    """Something else. On a failure the current goal stays."""
    try:
        return _state_of(conversation, goals.swap(conversation.id, req.goal_id))
    except GoalNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except AttemptPendingError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except UnusableAnswerError as exc:
        raise HTTPException(status_code=502, detail=UNUSABLE_ANSWER) from exc


@router.post("/goals/{goal_id}/hints", response_model=GuidedStateResponse)
def open_hints(
    goal_id: int,
    req: OpenHintsRequest,
    conversation: ConversationRecord = Depends(_open_guided),
    hints: GuidedHints = Depends(get_guided_hints),
):
    """The first press makes all three hints. Allowed while an attempt is checked."""
    try:
        return _state_of(conversation, hints.open(conversation.id, goal_id, req.opened))
    except GoalNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except UnusableAnswerError as exc:
        raise HTTPException(status_code=502, detail=UNUSABLE_ANSWER) from exc


@router.get("/goals/{goal_id}/speech")
def speak_phrase(
    goal_id: int,
    conversation: ConversationRecord = Depends(_open_guided),
    phrases: PhraseSpeech = Depends(get_phrase_speech),
):
    """A missing voice is the app's plain 503."""
    try:
        path = phrases.speak(conversation.id, goal_id, conversation.target_language)
    except GoalNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except HintsClosedError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return FileResponse(path, media_type=WAV_MEDIA_TYPE)


@router.post("/attempts", response_model=GuidedStateResponse)
def send_attempt(
    req: AttemptRequest,
    conversation: ConversationRecord = Depends(_open_guided),
    attempts: GuidedAttempts = Depends(get_guided_attempts),
    locks: TurnLocks = Depends(get_turn_locks),
):
    """Returns when the check ends."""
    if locks.is_held(conversation.id):
        raise HTTPException(status_code=409, detail=REPLY_IN_PROGRESS)
    sent = SentAttempt(req.attempt_id, req.round, req.as_draft(), req.replaces_message_id)
    try:
        state = attempts.send(conversation.id, sent, _languages_of(conversation))
    except REFUSALS as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return _state_of(conversation, state)


@router.post("/attempts/{attempt_id}/check", response_model=GuidedStateResponse)
def check_again(
    attempt_id: str,
    conversation: ConversationRecord = Depends(_open_guided),
    attempts: GuidedAttempts = Depends(get_guided_attempts),
):
    """Retry after a failed check."""
    state = attempts.check_again(conversation.id, attempt_id, _languages_of(conversation))
    return _state_of(conversation, state)


@router.post("/attempts/{attempt_id}/continue", response_model=GuidedStateResponse)
def continue_as_said(
    attempt_id: str,
    conversation: ConversationRecord = Depends(_open_guided),
    practice: GuidedPractice = Depends(get_guided_practice),
):
    return _state_of(conversation, practice.continue_as_said(conversation.id, attempt_id))


@router.delete("/attempts/{attempt_id}", response_model=GuidedStateResponse)
def drop_attempt(
    attempt_id: str,
    conversation: ConversationRecord = Depends(_open_guided),
    practice: GuidedPractice = Depends(get_guided_practice),
):
    """Try again, and Cancel during a redo."""
    return _state_of(conversation, practice.drop_attempt(conversation.id, attempt_id))
