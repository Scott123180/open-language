"""012 T120: the words and marks of a miss, all built in code (contracts/api.md §5)."""

import pytest

from app.guided_practice.models import AttemptState
from app.guided_practice.services.feedback import Mark, feedback_for, marks_for
from app.guided_practice.services.goal_act import ACT
from app.guided_practice.services.storage import GoalDetail
from app.practice_languages import ConversationLanguages
from app.services.storage.base import LearnerMessageDraft
from tests.support.guided_records import attempt_record, goal_record

MISSED, NATIVE, FAILED = AttemptState.MISSED, AttemptState.NATIVE, AttemptState.FAILED
NOT_ACROSS = "Not yet. This goal did not come across."
MISHEARD = " It may also have been misheard."
LANGUAGES = ConversationLanguages.of("es", "en")

WINDOW, MORNING, SEVILLE = (
    GoalDetail(None, "by the window"),
    GoalDetail("when", "tomorrow morning"),
    GoalDetail("where", "Seville"),
)
SAY = goal_record(
    text="Say that you want to go to Seville tomorrow morning, by the window.",
    details=(MORNING, SEVILLE, WINDOW),
)
ASK = goal_record(
    text="Ask what goes to Seville tomorrow morning, by the window.",
    details=(MORNING, SEVILLE, WINDOW),
)
NO = goal_record(
    text="Say no, and that you will eat outside tomorrow, by the window.",
    details=(GoalDetail("when", "tomorrow"), GoalDetail("where", "outside"), WINDOW),
)


def _feedback(goal, *missing, state=MISSED, is_low=None, provider_message=None):
    message = LearnerMessageDraft("Hola", "voice", 0.2, is_low)
    attempt = attempt_record(
        state, missing=missing, message=message, provider_message=provider_message
    )
    return feedback_for(goal, attempt, state, LANGUAGES)


@pytest.mark.parametrize(
    ("goal", "missing", "text"),
    [
        (SAY, (0,), "Nearly. You didn't say when: tomorrow morning."),
        (SAY, (0, 1), "Nearly. You didn't say when: tomorrow morning, or where: Seville."),
        (SAY, (2,), 'Nearly. You didn\'t say "by the window".'),
        (SAY, (0, 2), 'Nearly. You didn\'t say when: tomorrow morning, or "by the window".'),
        (ASK, (ACT,), "Nearly. You didn't ask a question."),
        (NO, (ACT,), "Nearly. You didn't say no."),
        (NO, (1, ACT), "Nearly. You didn't say no, or where: outside."),
        (NO, (0, 1, ACT), "Nearly. You didn't say no, or when: tomorrow, or where: outside."),
        (ASK, (0, ACT), "Nearly. You didn't ask a question, or say when: tomorrow morning."),
        (
            ASK,
            (0, 1, ACT),
            "Nearly. You didn't ask a question, or say when: tomorrow morning, or where: Seville.",
        ),
        (ASK, (2, ACT), 'Nearly. You didn\'t ask a question, or say "by the window".'),
        (NO, (2, ACT), 'Nearly. You didn\'t say no, or "by the window".'),
        (SAY, (0, 1, 2), NOT_ACROSS),
        (ASK, (0, 1, 2), NOT_ACROSS),
        (ASK, (0, 1, 2, ACT), NOT_ACROSS),
    ],
)
def test_a_miss_names_what_was_missing(goal, missing, text):
    assert _feedback(goal, *missing) == text


@pytest.mark.parametrize(
    ("detail", "named"),
    [
        (GoalDetail("when", "when the job starts"), "when the job starts"),
        (GoalDetail("how much", "How much the room costs"), "how much the room costs"),
        (GoalDetail("when", "what time the job starts"), "when: what time the job starts"),
        (GoalDetail("who", "whole families"), "who: whole families"),
    ],
)
def test_a_detail_that_starts_with_its_kind_does_not_say_it_twice(detail, named):
    goal = goal_record(details=(detail, MORNING))

    assert _feedback(goal, 0) == f"Nearly. You didn't say {named}."


def test_yes_is_named_too():
    goal = goal_record(text="Say yes, and that you want two tickets for tomorrow morning.")

    assert _feedback(goal, ACT) == "Nearly. You didn't say yes."


@pytest.mark.parametrize(("code", "name"), [("es", "Spanish"), ("de", "German")])
def test_words_in_the_native_language_are_met_with_a_reminder(code, name):
    attempt = attempt_record(NATIVE)

    text = feedback_for(SAY, attempt, NATIVE, ConversationLanguages.of(code, "en"))

    assert text == f"That was in English. Try it in {name}. A hint can help."


@pytest.mark.parametrize(
    ("provider_message", "text"),
    [
        (None, "Your meaning could not be checked. Your words are kept."),
        ("Start it.", "Your meaning could not be checked. Your words are kept. Start it."),
    ],
)
def test_a_failed_check_never_blames_the_words(provider_message, text):
    assert _feedback(SAY, state=FAILED, is_low=True, provider_message=provider_message) == text


@pytest.mark.parametrize("state", [MISSED, NATIVE])
def test_words_that_were_hardly_heard_may_be_misheard(state):
    missing = (0,) if state == MISSED else ()

    assert _feedback(SAY, *missing, state=state, is_low=True).endswith("." + MISHEARD)
    assert MISHEARD not in _feedback(SAY, *missing, state=state, is_low=False)


def test_an_attempt_being_checked_has_no_feedback():
    assert _feedback(SAY, state=AttemptState.CHECKING, is_low=True) is None


# --- marks ---------------------------------------------------------------------------------


def _marked(goal, *missing, state=MISSED) -> list[str]:
    marks = marks_for(goal, attempt_record(state, missing=missing), state)
    return [goal.text[mark.start : mark.end] for mark in marks]


def test_the_missing_parts_are_marked_in_the_order_of_the_goal():
    assert _marked(SAY, 0, 1) == ["Seville", "tomorrow morning"]


def test_the_words_of_the_act_are_marked():
    assert _marked(ASK, ACT) == ["Ask what"]
    assert _marked(NO, 1, ACT) == ["Say no", "outside"]


@pytest.mark.parametrize("missing", [(0, 1, 2), (0, 1, 2, ACT)])
def test_the_whole_goal_is_marked_when_nothing_came_across(missing):
    assert _marked(ASK, *missing) == [ASK.text]


@pytest.mark.parametrize("state", [AttemptState.CHECKING, NATIVE, FAILED])
def test_only_a_miss_marks_anything(state):
    assert _marked(SAY, 0, state=state) == []


def test_marks_never_overlap():
    goal = goal_record(
        text="Ask what time the first train leaves.",
        details=(GoalDetail("when", "what time"), GoalDetail("what", "the first train")),
    )

    assert _marked(goal, 0, ACT) == ["Ask what time"]


def test_a_detail_is_marked_whatever_its_capitals():
    goal = goal_record(details=(GoalDetail("how many", "Two Tickets"), MORNING))

    assert marks_for(goal, attempt_record(MISSED, missing=(0,)), MISSED) == (Mark(18, 29),)
