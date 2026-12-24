"""From the state of a guided conversation to what the client is sent (contracts/api.md §4)."""

from app.guided_practice.models import AttemptState
from app.guided_practice.schemas import (
    AttemptResponse,
    GoalResponse,
    GuidedStateResponse,
    HintsResponse,
    HintWordResponse,
    JoinedResponse,
)
from app.guided_practice.services.state import PracticeState
from app.guided_practice.services.storage import AttemptRecord, GoalRecord, JoinedMessage

CHECK_FAILED = "Your meaning could not be checked. Your words are kept."
WORDS_HINT, START_HINT, PHRASE_HINT = 1, 2, 3
"""How many hints must be open for each kind to be sent."""


def guided_state(state: PracticeState) -> GuidedStateResponse:
    return GuidedStateResponse(
        next_step=state.next_step,
        goal=_goal(state.goal),
        answered_goal=_goal(state.answered_goal),
        attempt=_attempt(state),
        outcomes=state.outcomes,
        latest_learner_message_id=state.saved.latest_learner_message_id,
        last_message_id=state.saved.last_message_id,
        state_number=state.saved.state_number,
        round=state.saved.round,
        joined=_joined(state.joined),
    )


def _joined(joined: JoinedMessage | None) -> JoinedResponse | None:
    if joined is None:
        return None
    return JoinedResponse(
        message_id=joined.message_id,
        content=joined.content,
        withdrawn_message_ids=list(joined.withdrawn_message_ids),
    )


def _goal(goal: GoalRecord | None) -> GoalResponse | None:
    if goal is None:
        return None
    return GoalResponse(
        id=goal.id, text=goal.text, hints_opened=goal.hints_opened, hints=_opened_hints(goal)
    )


def _opened_hints(goal: GoalRecord) -> HintsResponse:
    hints, opened = goal.hints, goal.hints_opened
    if hints is None or opened < WORDS_HINT:
        return HintsResponse()
    return HintsResponse(
        words=[HintWordResponse(word=pair.word, meaning=pair.meaning) for pair in hints.words],
        start=hints.start if opened >= START_HINT else None,
        phrase=hints.phrase if opened >= PHRASE_HINT else None,
    )


def _attempt(state: PracticeState) -> AttemptResponse | None:
    attempt = state.attempt
    if attempt is None:
        return None
    return AttemptResponse(
        attempt_id=attempt.attempt_id,
        content=attempt.message.content,
        state=state.attempt_state,
        feedback=_feedback(attempt, state.attempt_state),
        marks=[],
        replaces_message_id=attempt.replaces_message_id,
    )


def _feedback(attempt: AttemptRecord, attempt_state: AttemptState) -> str | None:
    if attempt_state != AttemptState.FAILED:
        return None
    return " ".join(filter(None, (CHECK_FAILED, attempt.provider_message)))
