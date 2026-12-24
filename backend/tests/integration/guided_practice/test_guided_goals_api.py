"""012 T082: making the goal for the partner's last line (contracts/api.md §4)."""

import json
from concurrent.futures import ThreadPoolExecutor

import pytest

from app.main import app
from app.services.llm.base import LLMError
from tests.support.scripted_goal_llm import PAYMENT, TICKETS, TOO_VAGUE
from tests.support.watched_once_per_key import watch_waiting

GOAL_TEXT = json.loads(TICKETS)["goal"]
ENDED = "This conversation has ended."
NOT_FOUND = "Conversation not found"


@pytest.fixture
def requests():
    with ThreadPoolExecutor(max_workers=2) as pool:
        yield pool


def test_the_goal_follows_the_partners_line(opened):
    state = opened.goal()

    assert (state["next_step"], state["goal"]["text"]) == ("answer", GOAL_TEXT)
    assert "Buenos días" in opened.goals.prompts[0]
    assert "Buy a Train Ticket" in opened.goals.prompts[0]


def test_a_goal_that_exists_is_returned_without_a_model_call(opened):
    assert opened.goal()["goal"] == opened.goal()["goal"]
    assert len(opened.goals.prompts) == 1


def test_a_custom_scenario_gets_goals_too(practice):
    practice.partner.tokens = ("Hola.",)
    practice.id = practice.conversations.create_conversation(
        "custom", "Custom Scenario", "es", "en", "m", "You sell old maps.", is_guided=True
    ).id
    practice.chat("open")

    assert practice.goal()["next_step"] == "answer"
    assert "You sell old maps." in practice.goals.prompts[0]


@pytest.mark.parametrize("step", ["open", "reply"])
def test_no_goal_is_made_when_none_is_due(practice, step):
    if step == "reply":
        practice.chat("open")
        practice.goal()
        practice.attempt()
    calls = len(practice.goals.prompts)

    assert practice.goal()["next_step"] == step
    assert len(practice.goals.prompts) == calls


def test_the_next_goal_knows_the_earlier_ones_and_what_was_said(opened):
    opened.goal()
    opened.attempt("Quiero dos billetes a Sevilla.")
    opened.chat("reply")

    state = opened.goal()

    assert state["goal"]["text"].startswith("Ask which platform")
    assert GOAL_TEXT in opened.goals.prompts[1]
    assert "Quiero dos billetes a Sevilla." in opened.goals.prompts[1]


def test_a_level_change_applies_from_the_next_goal(opened):
    opened.set(conversation_level="beginner")
    first = opened.goal()["goal"]
    opened.set(conversation_level="natural")

    assert opened.goal()["goal"] == first
    opened.attempt()
    opened.chat("reply")
    opened.goal()
    assert "at most 18 words" in opened.goals.prompts[0]
    assert "at most 18 words" not in opened.goals.prompts[1]


def test_an_ended_chat_gets_no_goal(opened):
    opened.end()

    assert opened.guided_refusal("goal") == (409, ENDED)
    assert opened.goals.prompts == []


def test_a_roleplay_gets_no_goal(opened):
    opened.id = opened.start(is_guided=False)

    assert opened.guided_refusal("goal") == (404, NOT_FOUND)


def test_a_provider_failure_is_a_503_in_its_own_words_and_can_be_retried(opened):
    opened.goals.answers = [LLMError("down", "Ollama is not running."), TICKETS]

    assert opened.guided_refusal("goal") == (503, "Ollama is not running.")
    assert opened.state()["next_step"] == "goal"
    assert opened.goal()["next_step"] == "answer"


def test_an_unusable_answer_is_a_502_and_can_be_retried(opened):
    opened.goals.answers = [TOO_VAGUE, TOO_VAGUE, PAYMENT]

    assert opened.guided_refusal("goal") == (502, "The answer could not be used.")
    assert opened.goal()["goal"]["text"] == "Say that you will pay by card."


def test_two_requests_for_one_goal_make_one_model_call(opened, requests):
    someone_waits = watch_waiting(app)
    gate = opened.goals.gate()
    first = requests.submit(opened.goal)
    assert opened.goals.has_started.wait(5)
    second = requests.submit(opened.goal)
    has_waited = someone_waits.wait(2)
    gate.set()

    assert has_waited
    assert first.result(5)["goal"] == second.result(5)["goal"]
    assert len(opened.goals.prompts) == 1


def test_a_goal_whose_line_is_no_longer_last_is_thrown_away(opened, requests):
    gate = opened.goals.gate()
    asked = requests.submit(opened.goal)
    assert opened.goals.has_started.wait(5)
    opened.conversations.save_message(opened.id, "assistant", "¿Hola?")
    gate.set()

    state = asked.result(5)

    assert (state["next_step"], state["goal"]) == ("goal", None)
    assert len(opened.goals.prompts) == 1


def test_ending_the_chat_while_a_goal_is_written_throws_it_away(opened, requests):
    gate = opened.goals.gate()
    asked = requests.submit(opened.goal)
    assert opened.goals.has_started.wait(5)
    opened.end()
    gate.set()

    state = asked.result(5)

    assert (state["next_step"], state["goal"]) == ("none", None)
