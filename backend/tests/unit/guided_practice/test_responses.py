"""012 T077: the saved state as the client gets it (contracts/api.md §4)."""

import json

import pytest

from app.guided_practice.models import AttemptState, GoalStatus
from app.guided_practice.responses import guided_state
from app.guided_practice.services.state import PracticeState
from app.guided_practice.services.storage import GoalHints, HintWord
from app.practice_languages import ConversationLanguages
from tests.support.guided_records import GOAL, NOW, attempt_record, goal_record, saved_state

HINTS = GoalHints(
    words=(HintWord("dos billetes", "two tickets"),),
    start="Quiero",
    phrase="Quiero dos billetes.",
)
LANGUAGES = ConversationLanguages.of("es", "en")
WORDS = [{"word": "dos billetes", "meaning": "two tickets"}]


def _body(**saved) -> dict:
    state = PracticeState(saved_state(**saved), NOW)
    return json.loads(guided_state(state, LANGUAGES).model_dump_json())


def test_the_state_has_every_field_of_the_contract():
    answered = goal_record(4, status=GoalStatus.MET, message_id=8, partner_message_id=7)
    current = goal_record(5, partner_message_id=9)

    body = _body(
        last_message_id=9,
        latest_learner_message_id=8,
        goals=(answered, current),
        state_number=14,
        round=2,
    )

    no_hints = {"words": [], "start": None, "phrase": None}
    assert body == {
        "next_step": "answer",
        "goal": {"id": 5, "text": current.text, "hints_opened": 0, "hints": no_hints},
        "answered_goal": {"id": 4, "text": answered.text, "hints_opened": 0, "hints": no_hints},
        "attempt": None,
        "outcomes": {"8": "met"},
        "latest_learner_message_id": 8,
        "last_message_id": 9,
        "state_number": 14,
        "round": 2,
        "joined": None,
    }


@pytest.mark.parametrize(
    ("opened", "words", "start", "phrase"),
    [
        (0, [], None, None),
        (1, WORDS, None, None),
        (2, WORDS, "Quiero", None),
        (3, WORDS, "Quiero", "Quiero dos billetes."),
    ],
)
def test_only_opened_hints_are_sent(opened, words, start, phrase):
    goal = goal_record(5, partner_message_id=1, hints_opened=opened, hints=HINTS)

    hints = _body(last_message_id=1, goals=(goal,))["goal"]["hints"]

    assert hints == {"words": words, "start": start, "phrase": phrase}


def test_an_attempt_being_checked_has_no_feedback():
    body = _body(last_message_id=1, attempt=attempt_record(replaces_message_id=2))

    assert body["attempt"] == {
        "attempt_id": "first",
        "content": "Quiero dos billetes.",
        "state": "checking",
        "feedback": None,
        "marks": [],
        "replaces_message_id": 2,
    }


@pytest.mark.parametrize(
    ("provider_message", "feedback"),
    [
        (None, "Your meaning could not be checked. Your words are kept."),
        (
            "Ollama is not running.",
            "Your meaning could not be checked. Your words are kept. Ollama is not running.",
        ),
    ],
)
def test_a_failed_check_says_so_in_the_fixed_words_and_the_providers(provider_message, feedback):
    attempt = attempt_record(AttemptState.FAILED, provider_message=provider_message)

    body = _body(last_message_id=1, attempt=attempt)

    assert (body["attempt"]["state"], body["attempt"]["feedback"]) == ("failed", feedback)


def test_a_miss_has_its_feedback_and_marks_from_the_goal_it_answers():
    """In a redo that is the answered goal, not the current one."""
    answered = goal_record(5, status=GoalStatus.MET, message_id=2)
    current = goal_record(6, text="Ask for the bill.", partner_message_id=3)
    attempt = attempt_record(AttemptState.MISSED, goal_id=5, missing=(0,), replaces_message_id=2)

    body = _body(
        last_message_id=3,
        latest_learner_message_id=2,
        goals=(answered, current),
        attempt=attempt,
        attempt_goal=answered,
    )

    start = GOAL.text.index("two tickets")
    assert body["attempt"]["feedback"] == "Nearly. You didn't say how many: two tickets."
    assert body["attempt"]["marks"] == [{"start": start, "end": start + len("two tickets")}]
