"""SQLiteGuidedStorage: each write is one transaction, in the order of data-model §5.

The statement that raises `state_number` comes first and takes SQLite's write lock. The
conditions are then read afresh, so no other request can change them before the commit.
"""

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import asdict
from datetime import datetime
from typing import TypeVar

from sqlalchemy import delete, insert, update
from sqlalchemy.dialects.sqlite import insert as upsert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.guided_practice.models import (
    AttemptState,
    GoalStatus,
    GuidedAttempt,
    GuidedGoal,
    GuidedSession,
)
from app.guided_practice.services import sqlite_reads as reads
from app.guided_practice.services.storage import (
    AttemptDraft,
    AttemptRecord,
    CheckResult,
    CheckTicket,
    GoalDraft,
    GoalHints,
    GoalRecord,
    GuidedStorage,
    JoinedMessage,
    NoGoalToAnswerError,
    RoundChangedError,
    SavedState,
)
from app.models.message import Message
from app.services.storage.base import ConversationEndedError, NotLatestMessageError
from app.services.storage.exchanges import insert_learner_message, withdraw_exchange

_Result = TypeVar("_Result")
_OUTDATED_CONSTRAINTS = frozenset(
    {
        "SQLITE_CONSTRAINT_FOREIGNKEY",
        "SQLITE_CONSTRAINT_PRIMARYKEY",
        "SQLITE_CONSTRAINT_UNIQUE",
    }
)


class _NoLongerWantedError(Exception):
    """A condition of the write does not hold any more, so it is thrown away."""


def _is_outdated(error: Exception) -> bool:
    """Whether the write named a row that has gone, or came second. Any other failure is a defect."""
    return (
        isinstance(error, IntegrityError) and error.orig.sqlite_errorname in _OUTDATED_CONSTRAINTS
    )


class SQLiteGuidedStorage(GuidedStorage):
    def __init__(self, db: Session, clock: Callable[[], datetime]) -> None:
        self._db = db
        self._clock = clock

    def read_state(self, conversation_id: int) -> SavedState:
        with self._one_moment():
            state_number, round_number = reads.counters(self._db, conversation_id)
            attempt = reads.pending_attempt(self._db, conversation_id)
            return SavedState(
                is_ended=reads.is_ended(self._db, conversation_id),
                last_message_id=reads.last_message_id(self._db, conversation_id),
                latest_learner_message_id=reads.latest_learner_message_id(
                    self._db, conversation_id
                ),
                goals=reads.goals(self._db, conversation_id),
                attempt=attempt,
                attempt_goal=attempt and self.get_goal(conversation_id, attempt.goal_id),
                state_number=state_number,
                round=round_number,
            )

    def get_goal(self, conversation_id: int, goal_id: int) -> GoalRecord | None:
        return reads.goal(self._db, conversation_id, goal_id)

    def save_goal(
        self, conversation_id: int, partner_message_id: int, goal: GoalDraft
    ) -> GoalRecord | None:
        def write() -> GoalRecord:
            self._require_line_without_goal(conversation_id, partner_message_id)
            self._withdraw_goals(conversation_id, GuidedGoal.status == GoalStatus.CURRENT.value)
            return self._insert_goal(conversation_id, partner_message_id, goal)

        return self._written(conversation_id, write)

    def swap_goal(
        self, conversation_id: int, goal_id: int, goal: GoalDraft, round_number: int
    ) -> GoalRecord | None:
        def write() -> GoalRecord:
            swapped = self._goal_to_swap(conversation_id, goal_id, round_number)
            # An attempt sent before the learner saw the new goal must not be checked against it.
            self._start_new_round(conversation_id)
            # First, because a conversation can have only one current goal.
            self._update_goal(goal_id, status=GoalStatus.SWAPPED.value)
            return self._insert_goal(conversation_id, swapped.partner_message_id, goal)

        return self._written(conversation_id, write)

    def save_hints(self, conversation_id: int, goal_id: int, hints: GoalHints) -> GoalHints | None:
        def write() -> None:
            goal = self.get_goal(conversation_id, goal_id)
            if goal is None or goal.hints is not None:
                raise _NoLongerWantedError
            self._update_goal(goal_id, hints=asdict(hints))

        self._written(conversation_id, write)
        goal = self.get_goal(conversation_id, goal_id)
        return None if goal is None else goal.hints

    def open_hints(self, conversation_id: int, goal_id: int, opened: int) -> None:
        def write() -> None:
            goal = self.get_goal(conversation_id, goal_id)
            if goal is None or goal.hints is None or goal.hints_opened >= opened:
                raise _NoLongerWantedError
            self._update_goal(goal_id, hints_opened=opened)

        self._written(conversation_id, write)

    def store_attempt(
        self, conversation_id: int, attempt: AttemptDraft, round_number: int
    ) -> AttemptRecord | None:
        def write() -> AttemptRecord | None:
            self._require_open_round(conversation_id, round_number)
            goal = self._goal_answered_by(conversation_id, attempt)
            self._delete_attempts(conversation_id)
            self._db.execute(
                insert(GuidedAttempt).values(_attempt_values(conversation_id, goal.id, attempt))
            )
            return reads.pending_attempt(self._db, conversation_id)

        return self._written(conversation_id, write)

    def save_check_result(
        self, conversation_id: int, check: CheckTicket, result: CheckResult
    ) -> bool:
        def write() -> bool:
            self._attempt_under(conversation_id, check)
            self._db.execute(
                update(GuidedAttempt)
                .where(GuidedAttempt.conversation_id == conversation_id)
                .values(
                    state=result.state.value,
                    missing=list(result.missing),
                    provider_message=result.provider_message,
                )
            )
            return True

        return self._written(conversation_id, write) or False

    def restart_check(
        self, conversation_id: int, attempt_id: str, check_deadline: datetime
    ) -> AttemptRecord | None:
        def write() -> AttemptRecord | None:
            failed = self._failed_attempt(conversation_id, attempt_id)
            self._db.execute(
                update(GuidedAttempt)
                .where(GuidedAttempt.conversation_id == conversation_id)
                .values(
                    state=AttemptState.CHECKING.value,
                    check_number=failed.check_number + 1,
                    check_deadline=check_deadline,
                    provider_message=None,
                )
            )
            return reads.pending_attempt(self._db, conversation_id)

        return self._written(conversation_id, write)

    def join(self, conversation_id: int, check: CheckTicket) -> JoinedMessage | None:
        def write() -> JoinedMessage:
            attempt = self._attempt_under(conversation_id, check)
            return self._joined(conversation_id, attempt, GoalStatus.MET)

        return self._written(conversation_id, write)

    def join_as_said(self, conversation_id: int, attempt_id: str) -> JoinedMessage | None:
        def write() -> JoinedMessage:
            attempt = self._attempt_not_accepted(conversation_id, attempt_id)
            return self._joined(conversation_id, attempt, GoalStatus.CONTINUED)

        return self._written(conversation_id, write)

    def delete_attempt(self, conversation_id: int, attempt_id: str) -> None:
        def write() -> None:
            self._start_new_round(conversation_id)
            self._delete_attempts(conversation_id, GuidedAttempt.attempt_id == attempt_id)

        self._written(conversation_id, write)

    def drop_unfinished_redo(self, conversation_id: int) -> None:
        def write() -> None:
            self._start_new_round(conversation_id)
            is_redo = GuidedAttempt.replaces_message_id.is_not(None)
            self._delete_attempts(conversation_id, is_redo)

        self._written(conversation_id, write)

    # --- transactions ---------------------------------------------------------------------

    @contextmanager
    def _one_moment(self) -> Iterator[None]:
        """Without a transaction, each SELECT would see the database at a time of its own."""
        self._db.connection().exec_driver_sql("BEGIN")
        try:
            yield
        finally:
            self._db.rollback()

    def _written(self, conversation_id: int, write: Callable[[], _Result]) -> _Result | None:
        """The result of one write, or None if it was thrown away."""
        try:
            self._raise_state_number(conversation_id)
            result = write()
            self._db.commit()
        except Exception as exc:
            self._db.rollback()
            if isinstance(exc, _NoLongerWantedError) or _is_outdated(exc):
                return None
            raise
        return result

    def _raise_state_number(self, conversation_id: int) -> None:
        self._db.execute(
            upsert(GuidedSession)
            .values(conversation_id=conversation_id, state_number=1)
            .on_conflict_do_update(
                index_elements=[GuidedSession.conversation_id],
                set_={"state_number": GuidedSession.state_number + 1},
            )
        )

    def _start_new_round(self, conversation_id: int) -> None:
        self._db.execute(
            update(GuidedSession)
            .where(GuidedSession.conversation_id == conversation_id)
            .values(round=GuidedSession.round + 1),
            execution_options={"synchronize_session": False},
        )

    # --- conditions -----------------------------------------------------------------------

    def _require_line_without_goal(self, conversation_id: int, partner_message_id: int) -> None:
        if (
            reads.is_ended(self._db, conversation_id)
            or reads.last_partner_line_id(self._db, conversation_id) != partner_message_id
            or self._current_goal(conversation_id) is not None
        ):
            raise _NoLongerWantedError

    def _goal_to_swap(self, conversation_id: int, goal_id: int, round_number: int) -> GoalRecord:
        """An attempt that was cancelled meanwhile has left no row, only a newer round."""
        goal = self._current_goal(conversation_id)
        _state_number, current_round = reads.counters(self._db, conversation_id)
        if (
            goal is None
            or goal.id != goal_id
            or round_number != current_round
            or reads.pending_attempt(self._db, conversation_id) is not None
            or reads.is_ended(self._db, conversation_id)
        ):
            raise _NoLongerWantedError
        return goal

    def _require_open_round(self, conversation_id: int, round_number: int) -> None:
        if reads.is_ended(self._db, conversation_id):
            raise ConversationEndedError("This conversation has ended.")
        _state_number, current_round = reads.counters(self._db, conversation_id)
        if round_number != current_round:
            raise RoundChangedError("The chat has changed. Check it and send again.")

    def _goal_answered_by(self, conversation_id: int, attempt: AttemptDraft) -> GoalRecord:
        if attempt.replaces_message_id is None:
            goal = self._current_goal(conversation_id)
        else:
            goal = self._goal_of_latest_message(conversation_id, attempt.replaces_message_id)
        if goal is None:
            raise NoGoalToAnswerError("There is no goal to answer yet.")
        return goal

    def _current_goal(self, conversation_id: int) -> GoalRecord | None:
        """The goal for the partner's last line. A current goal of another line is stale."""
        line_id = reads.last_partner_line_id(self._db, conversation_id)
        if line_id is None:
            return None
        return next(
            (
                goal
                for goal in reads.goals(self._db, conversation_id)
                if goal.status == GoalStatus.CURRENT and goal.partner_message_id == line_id
            ),
            None,
        )

    def _goal_of_latest_message(self, conversation_id: int, message_id: int) -> GoalRecord | None:
        if reads.latest_learner_message_id(self._db, conversation_id) != message_id:
            raise NotLatestMessageError("Only your latest message can be redone.")
        goals = reads.goals(self._db, conversation_id)
        return next((goal for goal in goals if goal.message_id == message_id), None)

    def _attempt_under(self, conversation_id: int, check: CheckTicket) -> AttemptRecord:
        """The attempt, if this check of it is still waited for."""
        attempt = reads.pending_attempt(self._db, conversation_id)
        if (
            attempt is None
            or attempt.check != check
            or attempt.state_at(self._clock()) != AttemptState.CHECKING
        ):
            raise _NoLongerWantedError
        return attempt

    def _attempt_not_accepted(self, conversation_id: int, attempt_id: str) -> AttemptRecord:
        attempt = reads.pending_attempt(self._db, conversation_id)
        if (
            attempt is None
            or attempt.attempt_id != attempt_id
            or attempt.state_at(self._clock()) == AttemptState.CHECKING
        ):
            raise _NoLongerWantedError
        return attempt

    def _failed_attempt(self, conversation_id: int, attempt_id: str) -> AttemptRecord:
        attempt = reads.pending_attempt(self._db, conversation_id)
        if (
            attempt is None
            or attempt.attempt_id != attempt_id
            or attempt.state_at(self._clock()) != AttemptState.FAILED
            or reads.is_ended(self._db, conversation_id)
        ):
            raise _NoLongerWantedError
        return attempt

    # --- joining --------------------------------------------------------------------------

    def _joined(
        self, conversation_id: int, attempt: AttemptRecord, outcome: GoalStatus
    ) -> JoinedMessage:
        if reads.is_ended(self._db, conversation_id):
            raise _NoLongerWantedError
        message = insert_learner_message(self._db, conversation_id, attempt.message)
        self._delete_attempts(conversation_id)
        withdrawn = self._withdraw_replaced(message, attempt.replaces_message_id)
        self._update_goal(attempt.goal_id, status=outcome.value, message_id=message.id)
        return JoinedMessage(message.id, message.content, withdrawn)

    def _withdraw_replaced(self, message: Message, replaced_id: int | None) -> tuple[int, ...]:
        """In a redo, the old exchange and the goals that followed it (FR-021, FR-065)."""
        if replaced_id is None:
            return ()
        # Before the messages: deleting a line clears `partner_message_id` in its goals.
        self._withdraw_goals(message.conversation_id, GuidedGoal.partner_message_id > replaced_id)
        try:
            return withdraw_exchange(self._db, message, replaced_id)
        except NotLatestMessageError as exc:
            raise _NoLongerWantedError from exc

    def _insert_goal(
        self, conversation_id: int, partner_message_id: int, goal: GoalDraft
    ) -> GoalRecord:
        self._db.execute(
            insert(GuidedGoal).values(_goal_values(conversation_id, partner_message_id, goal))
        )
        return reads.goals(self._db, conversation_id)[-1]

    def _update_goal(self, goal_id: int, **values) -> None:
        self._db.execute(update(GuidedGoal).where(GuidedGoal.id == goal_id).values(**values))

    def _withdraw_goals(self, conversation_id: int, condition) -> None:
        self._db.execute(
            update(GuidedGoal)
            .where(GuidedGoal.conversation_id == conversation_id, condition)
            .values(status=GoalStatus.WITHDRAWN.value)
        )

    def _delete_attempts(self, conversation_id: int, *conditions) -> None:
        self._db.execute(
            delete(GuidedAttempt).where(
                GuidedAttempt.conversation_id == conversation_id, *conditions
            )
        )


def _goal_values(conversation_id: int, partner_message_id: int, goal: GoalDraft) -> dict:
    return {
        "conversation_id": conversation_id,
        "partner_message_id": partner_message_id,
        "text": goal.text,
        "details": [asdict(detail) for detail in goal.details],
        "status": GoalStatus.CURRENT.value,
        "level": goal.level,
    }


def _attempt_values(conversation_id: int, goal_id: int, attempt: AttemptDraft) -> dict:
    return {
        "conversation_id": conversation_id,
        "attempt_id": attempt.attempt_id,
        "check_deadline": attempt.check_deadline,
        "goal_id": goal_id,
        "state": AttemptState.CHECKING.value,
        "replaces_message_id": attempt.replaces_message_id,
        **asdict(attempt.message),
    }
