"""What a saved guided conversation means for the learner now (data-model §6). Pure."""

import enum
from dataclasses import dataclass
from datetime import datetime

from app.guided_practice.models import AttemptState, GoalStatus
from app.guided_practice.services.storage import AttemptRecord, GoalRecord, SavedState


class NextStep(str, enum.Enum):
    OPEN = "open"
    CHECK = "check"
    DECIDE = "decide"
    REPLY = "reply"
    GOAL = "goal"
    ANSWER = "answer"
    NONE = "none"


@dataclass(frozen=True)
class PracticeState:
    """Saved rows, read at `now`, because a check fails by time alone."""

    saved: SavedState
    now: datetime

    @property
    def next_step(self) -> NextStep:
        if self.saved.is_ended:
            return NextStep.NONE
        if self.saved.last_message_id is None:
            return NextStep.OPEN
        if self.attempt_state is not None:
            is_checking = self.attempt_state == AttemptState.CHECKING
            return NextStep.CHECK if is_checking else NextStep.DECIDE
        if self.saved.last_message_id == self.saved.latest_learner_message_id:
            return NextStep.REPLY
        return NextStep.GOAL if self.goal is None else NextStep.ANSWER

    @property
    def goal(self) -> GoalRecord | None:
        """The current goal, if its line is still the last message; otherwise it is stale."""
        if self.saved.is_ended:
            return None
        return next((goal for goal in self.saved.goals if self._is_showing(goal)), None)

    @property
    def answered_goal(self) -> GoalRecord | None:
        """The goal behind the learner's latest message, which a redo brings back."""
        latest = self.saved.latest_learner_message_id
        if self.saved.is_ended or latest is None:
            return None
        return next((goal for goal in self.saved.goals if goal.message_id == latest), None)

    @property
    def attempt(self) -> AttemptRecord | None:
        """None in an ended chat: an attempt can never join it."""
        return None if self.saved.is_ended else self.saved.attempt

    @property
    def attempt_state(self) -> AttemptState | None:
        return None if self.attempt is None else self.attempt.state_at(self.now)

    @property
    def outcomes(self) -> dict[int, GoalStatus]:
        """How each answered message came to join, by message id."""
        return {
            goal.message_id: goal.status for goal in self.saved.goals if goal.message_id is not None
        }

    def _is_showing(self, goal: GoalRecord) -> bool:
        return (
            goal.status == GoalStatus.CURRENT
            and goal.partner_message_id == self.saved.last_message_id
        )
