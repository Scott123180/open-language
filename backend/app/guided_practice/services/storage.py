"""GuidedStorage: goals, the pending attempt and the two counters (012 data-model §4 to §5.1).

Every write is conditional: a result that arrives when it is no longer wanted changes nothing.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime

from app.guided_practice.models import AttemptState, GoalStatus
from app.services.storage.base import LearnerMessageDraft


class NoGoalToAnswerError(Exception):
    """An attempt answers a goal, and there is none showing. Ask for the goal first."""


class RoundChangedError(Exception):
    """The attempt was cancelled, the chat opened again, or the goal swapped, before it arrived."""


@dataclass(frozen=True)
class GoalDetail:
    kind: str | None
    text: str


@dataclass(frozen=True)
class HintWord:
    word: str
    meaning: str


@dataclass(frozen=True)
class GoalHints:
    words: tuple[HintWord, ...]
    start: str
    phrase: str


@dataclass(frozen=True)
class GoalDraft:
    """A goal that is not saved yet, with the level it was written for."""

    text: str
    details: tuple[GoalDetail, ...]
    level: str


@dataclass(frozen=True)
class GoalRecord:
    id: int
    partner_message_id: int | None
    text: str
    details: tuple[GoalDetail, ...]
    status: GoalStatus
    level: str
    hints_opened: int
    hints: GoalHints | None
    message_id: int | None


@dataclass(frozen=True)
class CheckTicket:
    """Names one check of one attempt, so that its result can reach no other."""

    attempt_id: str
    check_number: int


@dataclass(frozen=True)
class AttemptDraft:
    attempt_id: str
    message: LearnerMessageDraft
    check_deadline: datetime
    replaces_message_id: int | None = None


@dataclass(frozen=True)
class AttemptRecord:
    attempt_id: str
    check_number: int
    check_deadline: datetime
    goal_id: int
    message: LearnerMessageDraft
    state: AttemptState
    missing: tuple[int | str, ...]
    provider_message: str | None
    replaces_message_id: int | None

    @property
    def check(self) -> CheckTicket:
        return CheckTicket(self.attempt_id, self.check_number)

    def state_at(self, now: datetime) -> AttemptState:
        """A check past its deadline has failed, also when a restart lost it."""
        if self.state == AttemptState.CHECKING and now >= self.check_deadline:
            return AttemptState.FAILED
        return self.state


@dataclass(frozen=True)
class CheckResult:
    """Why an attempt was not accepted. `missing` holds indexes of the goal's details and "act"."""

    state: AttemptState
    missing: tuple[int | str, ...] = ()
    provider_message: str | None = None


@dataclass(frozen=True)
class JoinedMessage:
    message_id: int
    content: str
    withdrawn_message_ids: tuple[int, ...]


@dataclass(frozen=True)
class SavedState:
    """All that is saved about a guided conversation at one moment. `goals` has none withdrawn."""

    is_ended: bool
    last_message_id: int | None
    latest_learner_message_id: int | None
    goals: tuple[GoalRecord, ...]
    attempt: AttemptRecord | None
    attempt_goal: GoalRecord | None
    """What the attempt answers, also if that goal has been withdrawn since."""
    state_number: int
    round: int


class GoalNotFoundError(Exception):
    """No goal of this conversation has that id."""


class AttemptPendingError(Exception):
    """The learner is in the middle of answering this goal, so it cannot be swapped."""


class HintsClosedError(Exception):
    """The learner has not opened the hint that this needs."""


class GuidedStorage(ABC):
    @abstractmethod
    def read_state(self, conversation_id: int) -> SavedState:
        """What is saved now, all as of one moment. Changes nothing."""
        ...

    @abstractmethod
    def get_goal(self, conversation_id: int, goal_id: int) -> GoalRecord | None:
        """One goal of that conversation, in any status, or None."""
        ...

    @abstractmethod
    def save_goal(
        self, conversation_id: int, partner_message_id: int, goal: GoalDraft
    ) -> GoalRecord | None:
        """Save the goal for the partner's last line and withdraw a stale one.

        None, and nothing changed, if that line is not the last, already has its goal, or the
        chat has ended.
        """
        ...

    @abstractmethod
    def swap_goal(
        self, conversation_id: int, goal_id: int, goal: GoalDraft, round_number: int
    ) -> GoalRecord | None:
        """Put another goal, with closed hints, in the place of the one that is showing.

        Starts a new round, so that an attempt meant for the old goal is refused.
        None, and nothing changed, if that one no longer shows, the learner has sent an attempt
        since the swap began in `round_number`, or the chat has ended.
        """
        ...

    @abstractmethod
    def save_hints(self, conversation_id: int, goal_id: int, hints: GoalHints) -> GoalHints | None:
        """Save a goal's hints, still closed, and return what is stored.

        A goal that has hints already keeps them. None if the conversation has no such goal.
        """
        ...

    @abstractmethod
    def open_hints(self, conversation_id: int, goal_id: int, opened: int) -> None:
        """Open a goal's saved hints up to this number. Never closes one."""
        ...

    @abstractmethod
    def store_attempt(
        self, conversation_id: int, attempt: AttemptDraft, round_number: int
    ) -> AttemptRecord | None:
        """Keep an attempt to be checked, in place of any pending one.

        It answers the current goal, or, in a redo, the goal of the message it replaces. Raises
        ConversationEndedError, RoundChangedError, NotLatestMessageError or NoGoalToAnswerError,
        and then changes nothing. None if the conversation is gone.
        """
        ...

    @abstractmethod
    def save_check_result(
        self, conversation_id: int, check: CheckTicket, result: CheckResult
    ) -> bool:
        """Save why an attempt was not accepted; False if nobody waits for this check any more."""
        ...

    @abstractmethod
    def restart_check(
        self, conversation_id: int, attempt_id: str, check_deadline: datetime
    ) -> AttemptRecord | None:
        """Retry: a failed attempt is checked again, under a new ticket and deadline.

        None, and nothing changed, if that attempt has gone or has not failed, or the chat ended.
        """
        ...

    @abstractmethod
    def join(self, conversation_id: int, check: CheckTicket) -> JoinedMessage | None:
        """The accepted attempt becomes a message and meets its goal.

        In a redo the old exchange and its goals go in the same transaction. None, and nothing
        changed, if the check is no longer waited for or the chat has moved on.
        """
        ...

    @abstractmethod
    def join_as_said(self, conversation_id: int, attempt_id: str) -> JoinedMessage | None:
        """Continue: as `join`, for an attempt that was not accepted; None while it is checked."""
        ...

    @abstractmethod
    def delete_attempt(self, conversation_id: int, attempt_id: str) -> None:
        """Delete that attempt if it is still pending, and start a new round either way."""
        ...

    @abstractmethod
    def drop_unfinished_redo(self, conversation_id: int) -> None:
        """Delete a pending redo attempt in any state, and start a new round either way."""
        ...


def require_goal(storage: GuidedStorage, conversation_id: int, goal_id: int) -> GoalRecord:
    goal = storage.get_goal(conversation_id, goal_id)
    if goal is None:
        raise GoalNotFoundError("Goal not found")
    return goal
