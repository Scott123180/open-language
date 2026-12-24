"""012 T070: saved rows to `next_step`, every row of data-model §6 (FR-067)."""

import pytest

from app.guided_practice.models import AttemptState, GoalStatus
from app.guided_practice.services.state import NextStep, PracticeState
from tests.support.guided_records import (
    CHECK_TIME,
    NOW,
    attempt_record,
    goal_record,
    saved_state,
)

GOAL_SHOWING = {"last_message_id": 1, "goals": (goal_record(5, partner_message_id=1),)}


def _next_step(now=NOW, **saved) -> NextStep:
    return PracticeState(saved_state(**saved), now).next_step


def test_a_chat_without_messages_asks_for_the_opening_line():
    assert _next_step() == NextStep.OPEN


def test_an_attempt_in_time_is_being_checked():
    assert _next_step(**GOAL_SHOWING, attempt=attempt_record()) == NextStep.CHECK


@pytest.mark.parametrize("state", [AttemptState.MISSED, AttemptState.NATIVE, AttemptState.FAILED])
def test_a_judged_attempt_waits_for_the_learner(state):
    assert _next_step(**GOAL_SHOWING, attempt=attempt_record(state)) == NextStep.DECIDE


def test_a_check_past_its_deadline_reads_as_failed():
    state = PracticeState(
        saved_state(**GOAL_SHOWING, attempt=attempt_record()), now=NOW + CHECK_TIME
    )

    assert state.next_step == NextStep.DECIDE
    assert state.attempt_state == AttemptState.FAILED


def test_a_learners_message_waits_for_its_reply():
    assert _next_step(last_message_id=2, latest_learner_message_id=2) == NextStep.REPLY


def test_a_partner_line_without_a_goal_asks_for_one():
    assert _next_step(last_message_id=3, latest_learner_message_id=2) == NextStep.GOAL


def test_a_goal_for_the_last_line_can_be_answered():
    assert _next_step(**GOAL_SHOWING) == NextStep.ANSWER


def test_a_redo_attempt_counts_like_any_other():
    redo = attempt_record(AttemptState.MISSED, replaces_message_id=2)

    assert (
        _next_step(last_message_id=3, latest_learner_message_id=2, attempt=redo) == NextStep.DECIDE
    )


@pytest.mark.parametrize("status", [GoalStatus.SWAPPED, GoalStatus.MET])
def test_a_goal_that_is_not_current_reads_as_no_goal(status):
    goal = goal_record(5, partner_message_id=1, status=status)

    assert _next_step(last_message_id=1, goals=(goal,)) == NextStep.GOAL


def test_a_stale_goal_reads_as_no_goal():
    state = PracticeState(saved_state(last_message_id=2, goals=GOAL_SHOWING["goals"]), NOW)

    assert (state.next_step, state.goal) == (NextStep.GOAL, None)


@pytest.mark.parametrize(
    "saved",
    [
        {},
        GOAL_SHOWING,
        {**GOAL_SHOWING, "attempt": attempt_record()},
        {"last_message_id": 2, "latest_learner_message_id": 2},
    ],
)
def test_an_ended_chat_has_no_next_step(saved):
    assert _next_step(is_ended=True, **saved) == NextStep.NONE


def test_the_answered_goal_is_the_one_behind_the_latest_message():
    earlier = goal_record(3, status=GoalStatus.MET, message_id=2)
    answered = goal_record(4, status=GoalStatus.CONTINUED, message_id=4)
    state = PracticeState(
        saved_state(
            last_message_id=5, latest_learner_message_id=4, goals=(earlier, answered, goal_record())
        ),
        NOW,
    )

    assert state.answered_goal == answered


def test_before_the_first_message_no_goal_was_answered():
    assert PracticeState(saved_state(**GOAL_SHOWING), NOW).answered_goal is None


def test_the_outcomes_name_each_answered_message():
    goals = (
        goal_record(3, status=GoalStatus.MET, message_id=2),
        goal_record(4, status=GoalStatus.SWAPPED),
        goal_record(5, status=GoalStatus.CONTINUED, message_id=4),
        goal_record(6),
    )

    state = PracticeState(saved_state(goals=goals), NOW)

    assert state.outcomes == {2: GoalStatus.MET, 4: GoalStatus.CONTINUED}


def test_an_ended_chat_shows_no_goal_and_no_attempt_but_keeps_its_outcomes():
    answered = goal_record(4, status=GoalStatus.MET, message_id=2)
    saved = saved_state(
        is_ended=True,
        last_message_id=3,
        latest_learner_message_id=2,
        goals=(answered, goal_record(5, partner_message_id=3)),
        attempt=attempt_record(),
    )

    state = PracticeState(saved, NOW)

    assert (state.goal, state.answered_goal, state.attempt) == (None, None, None)
    assert state.outcomes == {2: GoalStatus.MET}


def test_a_goal_whose_line_is_gone_is_not_showing():
    state = PracticeState(saved_state(goals=(goal_record(partner_message_id=None),)), NOW)

    assert (state.next_step, state.goal) == (NextStep.OPEN, None)
