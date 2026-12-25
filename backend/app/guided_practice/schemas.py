"""The guided-practice API shapes (contracts/api.md §4)."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field, field_validator

from app.conversation_turns import LearnerMessageRequest
from app.guided_practice.models import AttemptState, GoalStatus
from app.guided_practice.services.state import NextStep

ATTEMPT_ID_MAX_LENGTH = 36
"""A UUID, made by the client."""


class AttemptRequest(LearnerMessageRequest):
    attempt_id: Annotated[str, Field(min_length=1, max_length=ATTEMPT_ID_MAX_LENGTH)]
    round: int
    # Narrower than a message's: a source that no message can have would block the join for good.
    input_source: Literal["voice", "keyboard"] = "keyboard"
    replaces_message_id: int | None = None

    @field_validator("content")
    @classmethod
    def _says_something(cls, content: str) -> str:
        if not content.strip():
            raise ValueError("An attempt needs some words.")
        return content


class SwapGoalRequest(BaseModel):
    """The goal that the learner saw when they pressed "Something else"."""

    goal_id: int


class OpenHintsRequest(BaseModel):
    """How many hints the learner wants open: the words, the start, the phrase."""

    opened: Annotated[int, Field(ge=1, le=3)]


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
