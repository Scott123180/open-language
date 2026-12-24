"""The guided-practice API shapes (contracts/api.md §4)."""

from pydantic import BaseModel

from app.guided_practice.models import AttemptState, GoalStatus
from app.guided_practice.services.state import NextStep


class HintWordResponse(BaseModel):
    word: str
    meaning: str


class HintsResponse(BaseModel):
    """Only what the learner has opened."""

    words: list[HintWordResponse] = []
    start: str | None = None
    phrase: str | None = None


class GoalResponse(BaseModel):
    id: int
    text: str
    hints_opened: int
    hints: HintsResponse


class MarkResponse(BaseModel):
    """A range of characters in the goal's text."""

    start: int
    end: int


class AttemptResponse(BaseModel):
    attempt_id: str
    content: str
    state: AttemptState
    feedback: str | None
    marks: list[MarkResponse]
    replaces_message_id: int | None


class JoinedResponse(BaseModel):
    message_id: int
    content: str
    withdrawn_message_ids: list[int]


class GuidedStateResponse(BaseModel):
    """`GuidedState`: what every guided endpoint except speech answers with."""

    next_step: NextStep
    goal: GoalResponse | None
    answered_goal: GoalResponse | None
    attempt: AttemptResponse | None
    outcomes: dict[int, GoalStatus]
    latest_learner_message_id: int | None
    last_message_id: int | None
    state_number: int
    round: int
    joined: JoinedResponse | None = None
