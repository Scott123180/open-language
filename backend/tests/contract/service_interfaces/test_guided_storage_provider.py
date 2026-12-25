"""012 T069: guided goals, the pending attempt, the counters and `join` (data-model §4 to §5.1).

`tab` and `other_tab` are two requests with a session each, as two browser tabs would have.
"""

from dataclasses import dataclass, replace
from datetime import datetime, timedelta

import pytest
from sqlalchemy import delete, event, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.guided_practice.models import AttemptState, GoalStatus, GuidedAttempt, GuidedGoal
from app.guided_practice.services.sqlite_storage import SQLiteGuidedStorage
from app.guided_practice.services.storage import (
    AttemptRecord,
    CheckResult,
    CheckTicket,
    GoalHints,
    GuidedStorage,
    HintWord,
    NoGoalToAnswerError,
    RoundChangedError,
)
from app.models.message import Message
from app.services.storage.base import (
    ConversationEndedError,
    LearnerMessageDraft,
    NotLatestMessageError,
)
from app.services.storage.sqlite import SQLiteStorageProvider
from tests.support.guided_records import CHECK_TIME, GOAL, NOW, attempt_draft, new_conversation
from tests.support.scratch_database import make_sessions

MISSED = CheckResult(AttemptState.MISSED, missing=(1, "act"))
OTHER_GOAL = replace(GOAL, text="Say that you will pay by card.")
LATER = NOW + 3 * CHECK_TIME
FAILED = CheckResult(AttemptState.FAILED, provider_message="Ollama is not running.")


class Clock:
    def __init__(self) -> None:
        self.now = NOW

    def __call__(self) -> datetime:
        return self.now


@dataclass
class Tab:
    """One request's session, with the two storages that share it."""

    session: Session
    guided: SQLiteGuidedStorage
    chat: SQLiteStorageProvider


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def tabs(tmp_path, clock):
    sessions = make_sessions(tmp_path / "guided.db")
    opened = [sessions(), sessions()]
    yield [Tab(s, SQLiteGuidedStorage(s, clock), SQLiteStorageProvider(s)) for s in opened]
    for session in opened:
        session.close()


@pytest.fixture
def tab(tabs) -> Tab:
    return tabs[0]


@pytest.fixture
def other_tab(tabs) -> Tab:
    return tabs[1]


@pytest.fixture
def chat_id(tab) -> int:
    return new_conversation(tab.chat).id


def _line(tab: Tab, chat_id: int, content: str = "¿Qué desea?") -> int:
    return tab.chat.save_message(chat_id, "assistant", content).id


def _with_goal(tab: Tab, chat_id: int) -> int:
    """A partner line and its goal; the goal's id."""
    return tab.guided.save_goal(chat_id, _line(tab, chat_id), GOAL).id


def _round(tab: Tab, chat_id: int) -> int:
    return tab.guided.read_state(chat_id).round


def _send(tab: Tab, chat_id: int, *args, **kwargs) -> CheckTicket:
    draft = attempt_draft(*args, **kwargs)
    return tab.guided.store_attempt(chat_id, draft, _round(tab, chat_id)).check


def _checking(tab: Tab, chat_id: int) -> AttemptRecord:
    _with_goal(tab, chat_id)
    _send(tab, chat_id)
    return tab.guided.read_state(chat_id).attempt


def _answered(tab: Tab, chat_id: int, attempt_id: str = "first") -> int:
    """A partner line whose goal the learner has met; the learner message's id."""
    _with_goal(tab, chat_id)
    return tab.guided.join(chat_id, _send(tab, chat_id, attempt_id)).message_id


def _loaded_attempt(tab: Tab) -> GuidedAttempt:
    """The row as this session holds it. Keep it: a session forgets an object nobody holds."""
    return tab.session.scalars(select(GuidedAttempt)).one()


def _allow_writes_during_reads(tab: Tab) -> None:
    """The app's own journal mode, in which a reader does not block a writer."""
    tab.session.execute(text("PRAGMA journal_mode=WAL"))
    tab.session.commit()


def _statuses(tab: Tab, chat_id: int) -> list[str]:
    goals = select(GuidedGoal.status).where(GuidedGoal.conversation_id == chat_id)
    return list(tab.session.scalars(goals.order_by(GuidedGoal.id)))


def _contents(tab: Tab, chat_id: int) -> list[str]:
    return [message.content for message in tab.chat.get_messages(chat_id)]


def test_the_sqlite_storage_is_a_guided_storage(tab):
    assert isinstance(tab.guided, GuidedStorage)


class TestReadingTheState:
    def test_a_new_conversation_has_nothing_yet(self, tab, chat_id):
        state = tab.guided.read_state(chat_id)

        assert (state.last_message_id, state.latest_learner_message_id) == (None, None)
        assert (state.goals, state.attempt, state.is_ended) == ((), None, False)
        assert (state.state_number, state.round) == (0, 0)

    def test_reading_changes_nothing(self, tab, chat_id):
        _with_goal(tab, chat_id)

        assert tab.guided.read_state(chat_id) == tab.guided.read_state(chat_id)

    def test_the_latest_messages_are_named(self, tab, chat_id):
        learner_id = _answered(tab, chat_id)
        reply_id = _line(tab, chat_id, "Muy bien.")

        state = tab.guided.read_state(chat_id)

        assert (state.latest_learner_message_id, state.last_message_id) == (learner_id, reply_id)

    def test_an_ended_conversation_says_so(self, tab, chat_id):
        tab.chat.complete_conversation(chat_id)

        assert tab.guided.read_state(chat_id).is_ended is True

    def test_another_conversations_rows_stay_out(self, tab, chat_id):
        _with_goal(tab, chat_id)
        _send(tab, chat_id)
        elsewhere = new_conversation(tab.chat).id

        state = tab.guided.read_state(elsewhere)

        assert (state.goals, state.attempt, state.last_message_id) == ((), None, None)

    def test_a_state_read_earlier_is_not_served_again(self, tab, other_tab, chat_id):
        _with_goal(tab, chat_id)
        check = _send(tab, chat_id)
        loaded = _loaded_attempt(tab)
        other_tab.guided.save_check_result(chat_id, check, MISSED)

        attempt = tab.guided.read_state(chat_id).attempt

        assert loaded is not None
        assert attempt.state == AttemptState.MISSED

    def test_everything_is_read_as_of_one_moment(self, tab, other_tab, chat_id):
        line_id = _line(tab, chat_id)
        _allow_writes_during_reads(tab)
        interruption = iter([lambda: other_tab.guided.save_goal(chat_id, line_id, GOAL)])

        def write_after_the_first_read(*args) -> None:
            if args[2].startswith("SELECT"):
                next(interruption, lambda: None)()

        event.listen(tab.session.get_bind(), "after_cursor_execute", write_after_the_first_read)

        state = tab.guided.read_state(chat_id)

        assert (state.state_number, state.goals) == (0, ())
        assert tab.guided.read_state(chat_id).state_number == 1

    def test_reading_leaves_no_transaction_open(self, tab, other_tab, chat_id):
        tab.guided.read_state(chat_id)

        assert _with_goal(other_tab, chat_id)
        assert _line(tab, chat_id)


class TestGoals:
    def test_a_goal_is_saved_with_its_line_details_and_level(self, tab, chat_id):
        line_id = _line(tab, chat_id)

        saved = tab.guided.save_goal(chat_id, line_id, GOAL)

        [goal] = tab.guided.read_state(chat_id).goals
        assert goal == saved
        assert (goal.partner_message_id, goal.text, goal.level) == (line_id, GOAL.text, "beginner")
        assert goal.details == GOAL.details
        assert (goal.status, goal.hints_opened) == (GoalStatus.CURRENT, 0)
        assert (goal.hints, goal.message_id) == (None, None)

    def test_a_second_goal_for_the_same_line_is_thrown_away(self, tab, other_tab, chat_id):
        line_id = _line(tab, chat_id)
        first = tab.guided.save_goal(chat_id, line_id, GOAL)

        assert other_tab.guided.save_goal(chat_id, line_id, GOAL) is None
        assert tab.guided.read_state(chat_id).goals == (first,)

    def test_a_goal_whose_line_is_no_longer_last_is_thrown_away(self, tab, chat_id):
        line_id = _line(tab, chat_id)
        _line(tab, chat_id, "¿Hola?")

        assert tab.guided.save_goal(chat_id, line_id, GOAL) is None

    def test_a_learners_message_gets_no_goal(self, tab, chat_id):
        assert tab.guided.save_goal(chat_id, _answered(tab, chat_id), GOAL) is None

    def test_a_goal_for_an_ended_chat_is_thrown_away(self, tab, other_tab, chat_id):
        line_id = _line(tab, chat_id)
        tab.chat.get_conversation(chat_id)
        other_tab.chat.complete_conversation(chat_id)

        assert tab.guided.save_goal(chat_id, line_id, GOAL) is None

    def test_a_second_opening_line_cannot_block_the_chat(self, tab, other_tab, chat_id):
        _with_goal(tab, chat_id)
        second = _with_goal(other_tab, chat_id)

        assert _statuses(tab, chat_id) == [GoalStatus.WITHDRAWN, GoalStatus.CURRENT]
        assert [goal.id for goal in tab.guided.read_state(chat_id).goals] == [second]

    def test_the_database_refuses_two_current_goals(self, tab, chat_id):
        _with_goal(tab, chat_id)
        copy = (
            "INSERT INTO guided_goals (conversation_id, text, details, status, level, "
            "hints_opened, created_at) SELECT conversation_id, text, details, status, level, "
            "hints_opened, created_at FROM guided_goals"
        )

        with pytest.raises(IntegrityError):
            tab.session.execute(text(copy))


class TestAttempts:
    def test_an_attempt_is_kept_apart_from_the_conversation(self, tab, chat_id):
        goal_id = _with_goal(tab, chat_id)
        spoken = LearnerMessageDraft("Quiero dos.", "voice", 0.41, True)
        draft = attempt_draft()
        draft = type(draft)(draft.attempt_id, spoken, draft.check_deadline)

        stored = tab.guided.store_attempt(chat_id, draft, 0)

        assert tab.guided.read_state(chat_id).attempt == stored
        assert (stored.message, stored.goal_id) == (spoken, goal_id)
        assert (stored.state, stored.check_number) == (AttemptState.CHECKING, 1)
        assert stored.check_deadline == NOW + CHECK_TIME
        assert _contents(tab, chat_id) == ["¿Qué desea?"]

    def test_a_new_attempt_replaces_the_pending_one(self, tab, chat_id):
        _with_goal(tab, chat_id)
        tab.guided.save_check_result(chat_id, _send(tab, chat_id), MISSED)

        _send(tab, chat_id, "second", "Dos billetes, por favor.")

        attempt = tab.guided.read_state(chat_id).attempt
        assert (attempt.attempt_id, attempt.state) == ("second", AttemptState.CHECKING)
        assert attempt.message.content == "Dos billetes, por favor."
        assert attempt.missing == ()

    def test_an_attempt_needs_a_goal(self, tab, chat_id):
        _line(tab, chat_id)

        with pytest.raises(NoGoalToAnswerError, match="There is no goal to answer yet."):
            tab.guided.store_attempt(chat_id, attempt_draft(), 0)

    def test_a_stale_goal_cannot_be_answered(self, tab, chat_id):
        _with_goal(tab, chat_id)
        _line(tab, chat_id, "¿Hola?")

        with pytest.raises(NoGoalToAnswerError):
            tab.guided.store_attempt(chat_id, attempt_draft(), 0)

    def test_a_goal_whose_line_is_gone_cannot_be_answered(self, tab, chat_id):
        """With the learner's message last there is no line either, but none is not a match."""
        _with_goal(tab, chat_id)
        tab.session.execute(delete(Message))
        tab.session.commit()
        tab.chat.save_message(chat_id, "user", "Hola.")

        with pytest.raises(NoGoalToAnswerError):
            tab.guided.store_attempt(chat_id, attempt_draft(), 0)

    def test_an_attempt_from_an_old_round_is_refused(self, tab, other_tab, chat_id):
        _with_goal(tab, chat_id)
        old_round = _round(tab, chat_id)
        other_tab.guided.delete_attempt(chat_id, "first")

        with pytest.raises(
            RoundChangedError, match="The chat has changed. Check it and send again."
        ):
            tab.guided.store_attempt(chat_id, attempt_draft(), old_round)

        assert tab.guided.read_state(chat_id).attempt is None

    def test_an_ended_chat_takes_no_attempt(self, tab, other_tab, chat_id):
        _with_goal(tab, chat_id)
        tab.chat.get_conversation(chat_id)
        other_tab.chat.complete_conversation(chat_id)

        with pytest.raises(ConversationEndedError, match="This conversation has ended."):
            tab.guided.store_attempt(chat_id, attempt_draft(), 0)

    def test_a_redo_brings_back_the_goal_its_message_answered(self, tab, chat_id):
        learner_id = _answered(tab, chat_id)
        [answered] = tab.guided.read_state(chat_id).goals
        _with_goal(tab, chat_id)

        _send(tab, chat_id, "redo", replaces_message_id=learner_id)

        attempt = tab.guided.read_state(chat_id).attempt
        assert (attempt.goal_id, attempt.replaces_message_id) == (answered.id, learner_id)

    def test_only_the_latest_message_can_be_redone(self, tab, chat_id):
        earlier_id = _answered(tab, chat_id)
        _answered(tab, chat_id, "second")

        with pytest.raises(NotLatestMessageError, match="Only your latest message can be redone."):
            _send(tab, chat_id, "redo", replaces_message_id=earlier_id)

    def test_a_refused_attempt_changes_nothing(self, tab, chat_id):
        _line(tab, chat_id)
        before = tab.guided.read_state(chat_id)

        with pytest.raises(NoGoalToAnswerError):
            tab.guided.store_attempt(chat_id, attempt_draft(), 0)

        assert tab.guided.read_state(chat_id) == before


class TestCheckResults:
    def test_a_result_is_saved_with_what_was_missing(self, tab, chat_id):
        _with_goal(tab, chat_id)

        assert tab.guided.save_check_result(chat_id, _send(tab, chat_id), MISSED) is True

        attempt = tab.guided.read_state(chat_id).attempt
        assert (attempt.state, attempt.missing) == (AttemptState.MISSED, (1, "act"))
        assert attempt.provider_message is None

    def test_a_failed_check_keeps_the_providers_words(self, tab, chat_id):
        _with_goal(tab, chat_id)

        tab.guided.save_check_result(chat_id, _send(tab, chat_id), FAILED)

        assert tab.guided.read_state(chat_id).attempt.provider_message == "Ollama is not running."

    def test_a_result_after_cancel_is_thrown_away(self, tab, other_tab, chat_id):
        _with_goal(tab, chat_id)
        check = _send(tab, chat_id)
        loaded = _loaded_attempt(tab)
        other_tab.guided.delete_attempt(chat_id, check.attempt_id)

        assert loaded is not None
        assert tab.guided.save_check_result(chat_id, check, MISSED) is False
        assert tab.guided.read_state(chat_id).attempt is None

    def test_a_result_for_a_replaced_attempt_is_thrown_away(self, tab, other_tab, chat_id):
        _with_goal(tab, chat_id)
        check = _send(tab, chat_id)
        _send(other_tab, chat_id, "second")

        assert tab.guided.save_check_result(chat_id, check, MISSED) is False
        assert tab.guided.read_state(chat_id).attempt.state == AttemptState.CHECKING

    def test_a_result_of_an_earlier_check_is_thrown_away(self, tab, other_tab, chat_id):
        _with_goal(tab, chat_id)
        check = _send(tab, chat_id)
        loaded = _loaded_attempt(tab)
        other_tab.session.execute(update(GuidedAttempt).values(check_number=2))
        other_tab.session.commit()

        assert loaded.check_number == 1
        assert tab.guided.save_check_result(chat_id, check, MISSED) is False

    def test_a_second_result_is_thrown_away(self, tab, chat_id):
        _with_goal(tab, chat_id)
        check = _send(tab, chat_id)
        tab.guided.save_check_result(chat_id, check, FAILED)

        assert tab.guided.save_check_result(chat_id, check, MISSED) is False
        assert tab.guided.read_state(chat_id).attempt.state == AttemptState.FAILED

    def test_a_result_at_the_deadline_is_too_late(self, tab, clock, chat_id):
        _with_goal(tab, chat_id)
        check = _send(tab, chat_id)
        clock.now = NOW + CHECK_TIME

        assert tab.guided.save_check_result(chat_id, check, MISSED) is False


class TestDroppingAttempts:
    @pytest.mark.parametrize("result", [None, MISSED, FAILED])
    def test_an_attempt_can_be_deleted_in_any_state(self, tab, chat_id, result):
        _with_goal(tab, chat_id)
        check = _send(tab, chat_id)
        if result is not None:
            tab.guided.save_check_result(chat_id, check, result)

        tab.guided.delete_attempt(chat_id, check.attempt_id)

        assert tab.guided.read_state(chat_id).attempt is None

    def test_a_late_press_never_deletes_a_newer_attempt(self, tab, chat_id):
        _with_goal(tab, chat_id)
        _send(tab, chat_id, "second")

        tab.guided.delete_attempt(chat_id, "first")

        assert tab.guided.read_state(chat_id).attempt.attempt_id == "second"

    def test_an_unfinished_redo_is_dropped_while_it_is_checked(self, tab, other_tab, chat_id):
        learner_id = _answered(tab, chat_id)
        check = _send(tab, chat_id, "redo", replaces_message_id=learner_id)

        other_tab.guided.drop_unfinished_redo(chat_id)

        assert tab.guided.read_state(chat_id).attempt is None
        assert tab.guided.join(chat_id, check) is None
        assert tab.guided.read_state(chat_id).latest_learner_message_id == learner_id

    def test_an_ordinary_attempt_stays(self, tab, chat_id):
        _with_goal(tab, chat_id)
        _send(tab, chat_id)

        tab.guided.drop_unfinished_redo(chat_id)

        assert tab.guided.read_state(chat_id).attempt.attempt_id == "first"


class TestJoining:
    def test_an_accepted_attempt_becomes_a_message_and_meets_its_goal(self, tab, chat_id):
        _with_goal(tab, chat_id)
        check = _send(tab, chat_id)

        joined = tab.guided.join(chat_id, check)

        state = tab.guided.read_state(chat_id)
        [goal] = state.goals
        assert (joined.content, joined.withdrawn_message_ids) == ("Quiero dos billetes.", ())
        assert (goal.status, goal.message_id) == (GoalStatus.MET, joined.message_id)
        assert (state.attempt, state.last_message_id) == (None, joined.message_id)
        assert _contents(tab, chat_id) == ["¿Qué desea?", "Quiero dos billetes."]

    def test_the_message_keeps_how_it_was_said(self, tab, chat_id):
        _with_goal(tab, chat_id)
        draft = attempt_draft()
        spoken = LearnerMessageDraft("Quiero dos.", "voice", 0.41, False)
        stored = tab.guided.store_attempt(
            chat_id, type(draft)(draft.attempt_id, spoken, draft.check_deadline), 0
        )

        joined = tab.guided.join(chat_id, stored.check)

        message = tab.chat.get_message(joined.message_id)
        assert (message.role, message.input_source) == ("user", "voice")
        assert (message.transcription_confidence, message.is_low_confidence) == (0.41, False)

    def test_a_late_acceptance_never_joins(self, tab, clock, chat_id):
        _with_goal(tab, chat_id)
        check = _send(tab, chat_id)
        clock.now = NOW + CHECK_TIME

        assert tab.guided.join(chat_id, check) is None
        assert _contents(tab, chat_id) == ["¿Qué desea?"]

    def test_an_acceptance_after_cancel_never_joins(self, tab, other_tab, chat_id):
        _with_goal(tab, chat_id)
        check = _send(tab, chat_id)
        loaded = _loaded_attempt(tab)
        other_tab.guided.delete_attempt(chat_id, check.attempt_id)

        assert loaded is not None
        assert tab.guided.join(chat_id, check) is None
        assert _contents(tab, chat_id) == ["¿Qué desea?"]

    def test_nothing_joins_an_ended_chat(self, tab, other_tab, chat_id):
        _with_goal(tab, chat_id)
        check = _send(tab, chat_id)
        tab.chat.get_conversation(chat_id)
        other_tab.chat.complete_conversation(chat_id)

        assert tab.guided.join(chat_id, check) is None
        assert _contents(tab, chat_id) == ["¿Qué desea?"]
        assert _statuses(tab, chat_id) == [GoalStatus.CURRENT]

    @pytest.mark.parametrize("result", [MISSED, CheckResult(AttemptState.NATIVE), FAILED])
    def test_continue_joins_what_was_not_accepted(self, tab, chat_id, result):
        _with_goal(tab, chat_id)
        tab.guided.save_check_result(chat_id, _send(tab, chat_id), result)

        joined = tab.guided.join_as_said(chat_id, "first")

        [goal] = tab.guided.read_state(chat_id).goals
        assert (goal.status, goal.message_id) == (GoalStatus.CONTINUED, joined.message_id)

    def test_continue_does_nothing_while_the_check_runs(self, tab, chat_id):
        _with_goal(tab, chat_id)
        _send(tab, chat_id)

        assert tab.guided.join_as_said(chat_id, "first") is None
        assert tab.guided.read_state(chat_id).attempt.state == AttemptState.CHECKING

    def test_continue_works_once_the_deadline_has_passed(self, tab, clock, chat_id):
        _with_goal(tab, chat_id)
        _send(tab, chat_id)
        clock.now = NOW + CHECK_TIME + timedelta(seconds=1)

        assert tab.guided.join_as_said(chat_id, "first") is not None

    def test_a_late_continue_never_joins_a_newer_attempt(self, tab, chat_id):
        _with_goal(tab, chat_id)
        tab.guided.save_check_result(chat_id, _send(tab, chat_id, "second"), MISSED)

        assert tab.guided.join_as_said(chat_id, "first") is None


class TestJoiningARedo:
    def _redone(self, tab: Tab, chat_id: int) -> tuple[int, int]:
        """A met goal and its reply's newer goal; (learner message, reply)."""
        learner_id = _answered(tab, chat_id)
        _with_goal(tab, chat_id)
        return learner_id, tab.guided.read_state(chat_id).last_message_id

    def test_the_old_exchange_goes_and_its_goal_is_met_again(self, tab, chat_id):
        learner_id, reply_id = self._redone(tab, chat_id)
        check = _send(tab, chat_id, "redo", "Tres billetes.", replaces_message_id=learner_id)

        joined = tab.guided.join(chat_id, check)

        [goal] = tab.guided.read_state(chat_id).goals
        assert joined.withdrawn_message_ids == (learner_id, reply_id)
        assert joined.message_id > reply_id
        assert (goal.status, goal.message_id) == (GoalStatus.MET, joined.message_id)
        assert _contents(tab, chat_id) == ["¿Qué desea?", "Tres billetes."]
        assert _statuses(tab, chat_id) == [GoalStatus.MET, GoalStatus.WITHDRAWN]

    def test_a_swapped_goal_of_the_old_reply_is_withdrawn_too(self, tab, chat_id):
        learner_id, _reply_id = self._redone(tab, chat_id)
        current = update(GuidedGoal).where(GuidedGoal.status == GoalStatus.CURRENT)
        tab.session.execute(current.values(status=GoalStatus.SWAPPED))
        tab.session.commit()

        tab.guided.join(chat_id, _send(tab, chat_id, "redo", replaces_message_id=learner_id))

        assert _statuses(tab, chat_id) == [GoalStatus.MET, GoalStatus.WITHDRAWN]

    def test_a_continued_redo_changes_the_goals_outcome(self, tab, chat_id):
        learner_id, _reply_id = self._redone(tab, chat_id)
        check = _send(tab, chat_id, "redo", replaces_message_id=learner_id)
        tab.guided.save_check_result(chat_id, check, MISSED)

        tab.guided.join_as_said(chat_id, "redo")

        assert _statuses(tab, chat_id) == [GoalStatus.CONTINUED, GoalStatus.WITHDRAWN]

    def test_a_redo_of_a_message_that_is_no_longer_latest_changes_nothing(
        self, tab, other_tab, chat_id
    ):
        learner_id, _reply_id = self._redone(tab, chat_id)
        check = _send(tab, chat_id, "redo", replaces_message_id=learner_id)
        other_tab.chat.save_message(chat_id, "user", "Otra cosa.")
        before = _contents(tab, chat_id), _statuses(tab, chat_id)

        assert tab.guided.join(chat_id, check) is None
        assert (_contents(tab, chat_id), _statuses(tab, chat_id)) == before


WRITES = {
    "save_goal": lambda tab, chat, line: tab.guided.save_goal(chat, line, GOAL),
    "store_attempt": lambda tab, chat, line: tab.guided.store_attempt(chat, attempt_draft(), 0),
    "save_check_result": lambda tab, chat, line: tab.guided.save_check_result(
        chat, CheckTicket("first", 1), MISSED
    ),
    "delete_attempt": lambda tab, chat, line: tab.guided.delete_attempt(chat, "first"),
    "drop_unfinished_redo": lambda tab, chat, line: tab.guided.drop_unfinished_redo(chat),
    "swap_goal": lambda tab, chat, line: tab.guided.swap_goal(chat, 1, OTHER_GOAL, 0),
    "save_hints": lambda tab, chat, line: tab.guided.save_hints(chat, 1, HINTS),
    "open_hints": lambda tab, chat, line: tab.guided.open_hints(chat, 1, 1),
    "restart_check": lambda tab, chat, line: tab.guided.restart_check(chat, "first", LATER),
    "join": lambda tab, chat, line: tab.guided.join(chat, CheckTicket("first", 1)),
    "join_as_said": lambda tab, chat, line: tab.guided.join_as_said(chat, "first"),
}


class TestCounters:
    @pytest.mark.parametrize("write", WRITES)
    def test_every_write_first_takes_the_lock_with_the_counter(self, tab, chat_id, write):
        line_id = _line(tab, chat_id)
        if write != "save_goal":
            tab.guided.save_goal(chat_id, line_id, GOAL)
        statements: list[str] = []
        listener = lambda *args: statements.append(args[2])  # noqa: E731
        event.listen(tab.session.get_bind(), "before_cursor_execute", listener)

        WRITES[write](tab, chat_id, line_id)

        assert statements[0].startswith("INSERT INTO guided_sessions")
        assert "ON CONFLICT (conversation_id) DO UPDATE" in statements[0]

    def test_every_write_raises_the_state_number(self, tab, chat_id):
        numbers = []
        for step in (_with_goal, _send):
            step(tab, chat_id)
            numbers.append(tab.guided.read_state(chat_id).state_number)
        tab.guided.join(chat_id, CheckTicket("first", 1))
        numbers.append(tab.guided.read_state(chat_id).state_number)

        assert numbers == [1, 2, 3]

    def test_a_write_that_is_thrown_away_raises_nothing(self, tab, chat_id):
        assert tab.guided.join_as_said(chat_id, "first") is None

        assert tab.guided.read_state(chat_id).state_number == 0

    def test_goals_attempts_and_joins_leave_the_round_alone(self, tab, chat_id):
        _answered(tab, chat_id)

        assert _round(tab, chat_id) == 0

    def test_a_swap_raises_the_round_so_no_answer_to_the_old_goal_is_taken(self, tab, chat_id):
        goal_id = _with_goal(tab, chat_id)

        tab.guided.swap_goal(chat_id, goal_id, OTHER_GOAL, 0)

        assert _round(tab, chat_id) == 1
        with pytest.raises(RoundChangedError):
            tab.guided.store_attempt(chat_id, attempt_draft(), 0)

    def test_a_swap_that_is_thrown_away_leaves_the_round_alone(self, tab, other_tab, chat_id):
        goal_id = _with_goal(tab, chat_id)
        _send(other_tab, chat_id)

        tab.guided.swap_goal(chat_id, goal_id, OTHER_GOAL, 0)

        assert _round(tab, chat_id) == 0

    @pytest.mark.parametrize("write", ["delete_attempt", "drop_unfinished_redo"])
    def test_a_cancel_and_a_resume_raise_the_round_with_nothing_to_delete(
        self, tab, chat_id, write
    ):
        WRITES[write](tab, chat_id, None)
        WRITES[write](tab, chat_id, None)

        assert _round(tab, chat_id) == 2


class TestIntegrityErrors:
    """A chat deleted meanwhile fails the counter's foreign key. That is never a 500."""

    GONE = 999

    @pytest.mark.parametrize("write", WRITES)
    def test_a_write_to_a_missing_chat_is_thrown_away(self, tab, write):
        assert not WRITES[write](tab, self.GONE, 1)

    def test_a_goal_the_table_cannot_hold_is_a_defect_and_is_raised(self, tab, chat_id):
        """Hidden, it would send the client round for ever, at the cost of a model call each time."""
        with pytest.raises(IntegrityError, match="NOT NULL"):
            tab.guided.save_goal(chat_id, _line(tab, chat_id), replace(GOAL, text=None))

        assert _with_goal(tab, chat_id)

    def test_a_second_current_goal_is_thrown_away(self, tab, chat_id, monkeypatch):
        """The unique index is the last guard, should the conditions ever miss one."""
        goal_id = _with_goal(tab, chat_id)
        monkeypatch.setattr(tab.guided, "_require_line_without_goal", lambda *_args: None)
        monkeypatch.setattr(tab.guided, "_withdraw_goals", lambda *_args: None)

        assert tab.guided.save_goal(chat_id, 1, GOAL) is None
        assert [goal.id for goal in tab.guided.read_state(chat_id).goals] == [goal_id]

    def test_the_session_can_be_used_afterwards(self, tab, chat_id):
        tab.guided.save_goal(self.GONE, 1, GOAL)

        assert _with_goal(tab, chat_id)


class TestOneGoal:
    def test_a_goal_is_found_whatever_became_of_it(self, tab, chat_id):
        first = _with_goal(tab, chat_id)
        _with_goal(tab, chat_id)

        assert tab.guided.get_goal(chat_id, first).status == GoalStatus.WITHDRAWN

    def test_a_goal_of_another_chat_is_not_found(self, tab, chat_id):
        goal_id = _with_goal(tab, chat_id)
        elsewhere = new_conversation(tab.chat).id

        assert tab.guided.get_goal(elsewhere, goal_id) is None


HINTS = GoalHints((HintWord("dos billetes", "two tickets"),), "Quiero…", "Quiero dos billetes.")


class TestHints:
    def test_hints_are_kept_with_their_goal_and_start_closed(self, tab, chat_id):
        goal_id = _with_goal(tab, chat_id)

        assert tab.guided.save_hints(chat_id, goal_id, HINTS) == HINTS

        goal = tab.guided.get_goal(chat_id, goal_id)
        assert (goal.hints, goal.hints_opened) == (HINTS, 0)

    def test_hints_that_come_second_are_not_used(self, tab, other_tab, chat_id):
        goal_id = _with_goal(tab, chat_id)
        other_tab.guided.save_hints(chat_id, goal_id, HINTS)

        stored = tab.guided.save_hints(chat_id, goal_id, replace(HINTS, phrase="Otra."))

        assert stored == HINTS

    def test_opening_never_closes_a_hint(self, tab, chat_id):
        goal_id = _with_goal(tab, chat_id)

        tab.guided.save_hints(chat_id, goal_id, HINTS)
        for opened in (2, 1):
            tab.guided.open_hints(chat_id, goal_id, opened)

        assert tab.guided.get_goal(chat_id, goal_id).hints_opened == 2

    def test_hints_that_were_never_made_cannot_be_opened(self, tab, chat_id):
        goal_id = _with_goal(tab, chat_id)

        tab.guided.open_hints(chat_id, goal_id, 1)

        assert tab.guided.get_goal(chat_id, goal_id).hints_opened == 0

    def test_a_goal_of_another_chat_is_left_alone(self, tab, chat_id):
        goal_id = _with_goal(tab, chat_id)
        elsewhere = new_conversation(tab.chat).id

        assert tab.guided.save_hints(elsewhere, goal_id, HINTS) is None
        tab.guided.open_hints(elsewhere, goal_id, 3)

        goal = tab.guided.get_goal(chat_id, goal_id)
        assert (goal.hints, goal.hints_opened) == (None, 0)


class TestRestartCheck:
    """Retry after a failed check (data-model §5)."""

    def test_a_failed_attempt_is_checked_again_until_a_new_deadline(self, tab, chat_id):
        first = _checking(tab, chat_id)
        tab.guided.save_check_result(chat_id, first.check, FAILED)

        again = tab.guided.restart_check(chat_id, "first", LATER)

        assert (again.state, again.check_deadline) == (AttemptState.CHECKING, LATER)
        assert (again.check, again.provider_message) == (CheckTicket("first", 2), None)
        assert again.message == first.message
        assert tab.guided.read_state(chat_id).attempt == again

    def test_an_attempt_whose_time_ran_out_can_be_checked_again(self, tab, chat_id, clock):
        first = _checking(tab, chat_id)
        clock.now = first.check_deadline

        again = tab.guided.restart_check(chat_id, "first", LATER)

        assert again.check == CheckTicket("first", 2)
        assert not tab.guided.save_check_result(chat_id, first.check, MISSED)
        assert tab.guided.join(chat_id, first.check) is None

    @pytest.mark.parametrize("result", [None, MISSED, CheckResult(AttemptState.NATIVE)])
    def test_only_a_failed_check_starts_again(self, tab, chat_id, result):
        first = _checking(tab, chat_id)
        if result is not None:
            tab.guided.save_check_result(chat_id, first.check, result)
        before = tab.guided.read_state(chat_id)

        assert tab.guided.restart_check(chat_id, "first", LATER) is None
        assert tab.guided.read_state(chat_id) == before

    def test_another_attempt_or_an_ended_chat_is_left_alone(self, tab, other_tab, chat_id):
        first = _checking(tab, chat_id)
        tab.guided.save_check_result(chat_id, first.check, FAILED)

        assert tab.guided.restart_check(chat_id, "second", LATER) is None
        other_tab.chat.complete_conversation(chat_id)
        assert tab.guided.restart_check(chat_id, "first", LATER) is None


class TestSwappingAGoal:
    """Something else (data-model §4 and §5)."""

    def test_another_goal_takes_its_place_with_closed_hints(self, tab, chat_id):
        goal_id = _with_goal(tab, chat_id)
        tab.guided.save_hints(chat_id, goal_id, HINTS)
        tab.guided.open_hints(chat_id, goal_id, 2)
        old = tab.guided.get_goal(chat_id, goal_id)

        new = tab.guided.swap_goal(chat_id, goal_id, OTHER_GOAL, 0)

        assert (new.text, new.status) == (OTHER_GOAL.text, GoalStatus.CURRENT)
        assert (new.hints, new.hints_opened) == (None, 0)
        assert new.partner_message_id == old.partner_message_id
        assert _statuses(tab, chat_id) == ["swapped", "current"]

    def test_only_the_goal_that_is_showing_can_be_swapped(self, tab, chat_id):
        first = _with_goal(tab, chat_id)
        tab.guided.swap_goal(chat_id, first, OTHER_GOAL, 0)
        before = tab.guided.read_state(chat_id)

        assert tab.guided.swap_goal(chat_id, first, OTHER_GOAL, 0) is None
        assert tab.guided.read_state(chat_id) == before

    def test_a_goal_whose_line_is_no_longer_last_is_not_swapped(self, tab, chat_id):
        goal_id = _with_goal(tab, chat_id)
        _line(tab, chat_id, "¿Hola?")

        assert tab.guided.swap_goal(chat_id, goal_id, OTHER_GOAL, 0) is None

    def test_a_swap_is_dropped_while_an_attempt_is_pending(self, tab, other_tab, chat_id):
        goal_id = _with_goal(tab, chat_id)
        _send(other_tab, chat_id)

        assert tab.guided.swap_goal(chat_id, goal_id, OTHER_GOAL, 0) is None
        assert _statuses(tab, chat_id) == ["current"]

    def test_a_swap_is_dropped_when_an_attempt_has_come_and_gone(self, tab, other_tab, chat_id):
        goal_id = _with_goal(tab, chat_id)
        _send(other_tab, chat_id)
        other_tab.guided.delete_attempt(chat_id, "first")

        assert tab.guided.swap_goal(chat_id, goal_id, OTHER_GOAL, 0) is None
        assert tab.guided.swap_goal(chat_id, goal_id, OTHER_GOAL, 1) is not None

    def test_a_goal_of_an_ended_chat_is_not_swapped(self, tab, other_tab, chat_id):
        goal_id = _with_goal(tab, chat_id)
        other_tab.chat.complete_conversation(chat_id)

        assert tab.guided.swap_goal(chat_id, goal_id, OTHER_GOAL, 0) is None
