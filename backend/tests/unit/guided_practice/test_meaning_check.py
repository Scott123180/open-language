"""012 T119: one yes or no for each part of the goal, and in doubt yes (research R9)."""

import json
import re

import pytest

from app.guided_practice.models import AttemptState
from app.guided_practice.services.goal_act import ACT
from app.guided_practice.services.meaning_check import MeaningQuestion, StructuredMeaningCheck
from app.guided_practice.services.storage import CheckResult, GoalDetail
from app.practice_languages import PRACTICE_LANGUAGES, ConversationLanguages
from app.services.llm.base import LLMError
from tests.support.guided_records import goal_record
from tests.support.scripted_check_llm import ScriptedCheckLLM, judged

SAID = "Quiero dos billetes para mañana por la mañana."
QUESTION_GOAL = goal_record(
    text="Ask what time the first train to Seville leaves.",
    details=(GoalDetail("what", "the first train"), GoalDetail("where", "Seville")),
)
SAYS_NO = goal_record(
    text="Say no, and that you will eat outside at seven.",
    details=(GoalDetail("where", "outside"), GoalDetail("when", "seven")),
)
FAILED = CheckResult(AttemptState.FAILED)


def _check(answer, goal=None, code="es"):
    llm = ScriptedCheckLLM(answer)
    languages = ConversationLanguages.of(code, "en")
    question = MeaningQuestion(goal or goal_record(), SAID, languages)
    return StructuredMeaningCheck(llm).check(question), llm


def _keys(goal=None, code="es") -> list[str]:
    _result, llm = _check(judged(), goal, code)
    return llm.schemas[0]["required"]


def _missed(*missing) -> CheckResult:
    return CheckResult(AttemptState.MISSED, missing)


# --- the questions -------------------------------------------------------------------------


def test_the_keys_are_the_details_and_the_language_comes_last():
    assert _keys() == ["two_tickets", "tomorrow_morning", "in_spanish"]


@pytest.mark.parametrize(
    ("goal", "act_key"), [(QUESTION_GOAL, "asks_a_question"), (SAYS_NO, "says_no")]
)
def test_a_goal_with_an_act_has_one_more_key(goal, act_key):
    assert _keys(goal)[2:] == [act_key, "in_spanish"]


@pytest.mark.parametrize("code", PRACTICE_LANGUAGES)
def test_the_language_question_is_about_the_practice_language(code):
    name = PRACTICE_LANGUAGES[code].name

    _result, llm = _check(judged(), code=code)

    assert llm.schemas[0]["required"][-1] == f"in_{name.lower()}"
    assert f"learner of {name}" in llm.prompts[0]


def test_every_key_is_answered_with_yes_or_no():
    _result, llm = _check(judged())

    kinds = [value["type"] for value in llm.schemas[0]["properties"].values()]
    assert kinds == ["boolean"] * 3


@pytest.mark.parametrize(
    "texts",
    [
        ("a café, at 8:30!", "Málaga"),
        ("two tickets", "two, tickets"),
        ("in Spanish", "asks a question"),
        ("a very long detail " * 6 + "one", "a very long detail " * 6 + "two"),
        ("寿司", "ラーメン"),
        ("tickets 2", "tickets"),
        ("tickets", "tickets.", "tickets 2"),
    ],
)
def test_keys_are_plain_short_and_unique(texts):
    goal = goal_record(
        text="Ask what this is.", details=tuple(GoalDetail(None, text) for text in texts)
    )

    keys = _keys(goal)

    assert len(set(keys)) == len(keys) == len(texts) + 2
    assert keys[-2:] == ["asks_a_question", "in_spanish"]
    assert all(re.fullmatch(r"[A-Za-z0-9_]{1,64}", key) for key in keys)


def test_the_prompt_has_the_goal_and_what_was_said_and_accepts_when_in_doubt():
    _result, llm = _check(judged())

    assert goal_record().text in llm.prompts[0]
    assert SAID in llm.prompts[0]
    assert "also true when you are not sure" in llm.prompts[0].lower()
    assert "Grammar" in llm.prompts[0]


def test_only_goals_with_an_act_get_the_act_prompt():
    _result, plain = _check(judged())
    _result, act = _check(judged(), QUESTION_GOAL)

    assert "asks_a_question" not in plain.prompts[0]
    assert "says_no" not in plain.prompts[0]
    assert act.prompts[0].count("asks_a_question") >= 3
    assert plain.prompts[0].count("Learner:") == 6
    assert act.prompts[0].count("Learner:") == 7


# --- the answer ----------------------------------------------------------------------------


def test_every_part_said_is_accepted():
    answer = json.dumps({"two_tickets": True, "tomorrow_morning": True, "in_spanish": True})

    assert _check(answer)[0] is None


@pytest.mark.parametrize(
    "answer",
    [
        "{}",
        json.dumps({"two_tickets": True}),
        json.dumps({"two_tickets": None, "tomorrow_morning": "not sure"}),
        json.dumps({"something_else": False}),
    ],
)
def test_what_is_not_a_clear_no_counts_as_a_yes(answer):
    assert _check(answer)[0] is None


def test_the_missing_parts_are_named_by_their_place_in_the_goal():
    assert _check(judged("tomorrow_morning"))[0] == _missed(1)
    assert _check(judged("tomorrow_morning", "two_tickets"))[0] == _missed(0, 1)


def test_a_missing_act_is_named():
    assert _check(judged("asks_a_question"), QUESTION_GOAL)[0] == _missed(ACT)
    assert _check(judged("says_no", "seven"), SAYS_NO)[0] == _missed(1, ACT)


@pytest.mark.parametrize("others", [(), ("two_tickets",), ("two_tickets", "tomorrow_morning")])
def test_words_in_the_native_language_are_no_miss_of_a_part(others):
    assert _check(judged("in_spanish", *others))[0] == CheckResult(AttemptState.NATIVE)


@pytest.mark.parametrize("answer", ["", "yes", "[]", "true", '{"two_tickets": fal'])
def test_an_unreadable_answer_is_a_failed_check(answer):
    assert _check(answer)[0] == FAILED


def test_a_provider_error_is_raised():
    with pytest.raises(LLMError, match="down"):
        _check(LLMError("down", "Start it."))
