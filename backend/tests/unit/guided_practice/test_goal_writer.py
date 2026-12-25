"""012 T081: one model call writes a goal, and one more may repair it (research R11)."""

import json

import pytest

from app.conversation_levels import ConversationLevel
from app.guided_practice.prompts import GoalRequest
from app.guided_practice.services.answers import UnusableAnswerError
from app.guided_practice.services.goal_writer import GoalWriter
from app.guided_practice.services.storage import GoalDetail
from app.practice_languages import PRACTICE_LANGUAGES, ConversationLanguages
from app.services.llm.base import LLMError
from tests.support.scripted_goal_llm import (
    PAYMENT,
    TICKETS,
    TOO_VAGUE,
    ScriptedGoalLLM,
    goal_answer,
)

PARTNER_LINES = {
    "es": "Buenos días. ¿Qué desea?",
    "de": "Guten Tag. Was möchten Sie?",
    "it": "Buongiorno. Che cosa desidera?",
}


def _request(**changes) -> GoalRequest:
    fields = {
        "scenario_title": "Buy a Train Ticket",
        "scenario_description": "Purchase a train ticket at a station.",
        "partner_role": "You are a ticket agent.",
        "languages": ConversationLanguages.of("es", "en"),
        "level": ConversationLevel.BEGINNER,
        "partner_line": PARTNER_LINES["es"],
        "learner_line": None,
        "earlier_goals": (),
    }
    return GoalRequest(**{**fields, **changes})


def _prompt(**changes) -> str:
    llm = ScriptedGoalLLM(PAYMENT)
    GoalWriter(llm).write(_request(**changes))
    return llm.prompts[0]


@pytest.mark.parametrize("code", PRACTICE_LANGUAGES)
def test_a_goal_is_written_in_one_call_for_every_practice_language(code):
    llm = ScriptedGoalLLM(TICKETS)
    request = _request(
        languages=ConversationLanguages.of(code, "en"), partner_line=PARTNER_LINES[code]
    )

    goal = GoalWriter(llm).write(request)

    assert goal.text == "Say that you want two tickets to Seville for tomorrow morning."
    assert goal.details[0] == GoalDetail("how many", "two tickets")
    assert goal.level == "beginner"
    [prompt] = llm.prompts
    assert PRACTICE_LANGUAGES[code].name in prompt
    assert PARTNER_LINES[code] in prompt


def test_the_prompt_describes_the_scene():
    prompt = _prompt(learner_line="Hola, buenos días.")

    for part in (
        "Buy a Train Ticket",
        "Purchase a train ticket at a station.",
        "You are a ticket agent.",
        "Hola, buenos días.",
        "English",
    ):
        assert part in prompt


def test_the_level_shapes_the_prompt_and_is_kept_with_the_goal():
    beginner, natural = _prompt(), _prompt(level=ConversationLevel.NATURAL)
    goal = GoalWriter(ScriptedGoalLLM(PAYMENT)).write(_request(level=ConversationLevel.NATURAL))

    assert "at most 18 words" in beginner
    assert "at most 8 words per sentence" in beginner
    assert "at most" not in natural
    assert goal.level == "natural"


def test_a_beginner_is_given_one_statement_or_one_question():
    prompt = _prompt()

    assert "either one statement or one question, never both" in prompt
    assert "at least two details" in prompt


def test_a_joined_beginner_goal_is_written_again_as_one_thing():
    joined = goal_answer(
        "Say that you have two bags, and ask where the platform is.",
        "what: two bags",
        "where: platform",
    )
    llm = ScriptedGoalLLM(joined, TICKETS)

    GoalWriter(llm).write(_request())

    assert "joined a statement and a question" in llm.prompts[1]


def test_the_prompt_asks_for_details_of_one_thing_without_a_preposition():
    prompt = _prompt()

    assert "Each detail is one thing" in prompt
    assert '"where: Madrid", not "where: to Madrid"' in prompt


def test_the_prompt_holds_the_last_eight_earlier_goals():
    earlier = tuple(f"Ask about item {number}." for number in range(10))

    prompt = _prompt(earlier_goals=earlier)

    assert all(goal in prompt for goal in earlier[2:])
    assert not any(goal in prompt for goal in earlier[:2])


def test_the_prompt_asks_for_a_farewell_or_a_new_need_when_the_scene_ends():
    prompt = _prompt()

    assert "saying goodbye" in prompt
    assert "farewell" in prompt
    assert "need" in prompt


def test_a_farewell_with_a_detail_is_used():
    farewell = goal_answer(
        "Say goodbye, and that you will come back on Friday.", "what: come back", "when: on Friday"
    )

    goal = GoalWriter(ScriptedGoalLLM(farewell)).write(_request(partner_line="¡Buen viaje!"))

    assert goal.text.startswith("Say goodbye")


@pytest.mark.parametrize(
    "unusable",
    [
        TOO_VAGUE,
        "not json",
        "[]",
        json.dumps({"goal": "Say hello."}),
        json.dumps({"goal": 3, "details": "x"}),
        json.dumps({"goal": "Say hello.", "details": [1, None]}),
    ],
)
def test_an_unusable_answer_is_written_once_more(unusable):
    llm = ScriptedGoalLLM(unusable, TICKETS)

    assert GoalWriter(llm).write(_request()).text.startswith("Say that you want two tickets")
    assert len(llm.prompts) == 2


def test_the_second_try_is_told_what_was_wrong():
    llm = ScriptedGoalLLM(TOO_VAGUE, TICKETS)

    GoalWriter(llm).write(_request())

    assert llm.prompts[1].startswith(llm.prompts[0])
    assert "Say that you want water." in llm.prompts[1]


def test_only_a_repeat_names_an_earlier_goal():
    thin = "Say that you want water."
    llm = ScriptedGoalLLM(TOO_VAGUE, TICKETS)

    GoalWriter(llm).write(_request(earlier_goals=(thin,)))

    reason = llm.prompts[1].partition("It cannot be used: ")[2]
    assert "separate details" in reason
    assert thin not in reason


def test_two_unusable_answers_are_a_failure():
    llm = ScriptedGoalLLM(TOO_VAGUE, "not json", TICKETS)

    with pytest.raises(UnusableAnswerError):
        GoalWriter(llm).write(_request())

    assert len(llm.prompts) == 2


def test_a_goal_older_than_the_prompt_still_counts_as_a_repeat():
    first = json.loads(TICKETS)["goal"]
    llm = ScriptedGoalLLM(TICKETS, PAYMENT)
    earlier = (first, *(f"Ask about item {number}." for number in range(8)))

    goal = GoalWriter(llm).write(_request(earlier_goals=earlier))

    assert goal.text == "Say that you will pay by card."
    assert first not in llm.prompts[0]
    assert f'the goal repeated an earlier one: "{first}"' in llm.prompts[1]


def test_a_provider_error_is_raised_at_once():
    llm = ScriptedGoalLLM(LLMError("down", "Ollama is not running."), TICKETS)

    with pytest.raises(LLMError, match="down"):
        GoalWriter(llm).write(_request())

    assert len(llm.prompts) == 1
