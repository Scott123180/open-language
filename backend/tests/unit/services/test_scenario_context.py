"""012 T010: the scene of a conversation, as its prompts describe it."""

from datetime import UTC, datetime

from app.services.scenario.context import resolve_scenario_context
from app.services.scenario.static import StaticScenarioProvider
from app.services.storage.base import ConversationRecord


def _conversation(scenario_id: str, custom_prompt: str | None = None) -> ConversationRecord:
    return ConversationRecord(
        id=1,
        scenario_id=scenario_id,
        scenario_title="A title",
        target_language="es",
        native_language="en",
        llm_model="fake-model",
        status="active",
        started_at=datetime.now(UTC),
        ended_at=None,
        custom_prompt=custom_prompt,
    )


def test_a_built_in_scenario_gives_its_own_description_and_partner():
    context = resolve_scenario_context(
        _conversation("order-at-restaurant"), StaticScenarioProvider()
    )

    assert context == (
        "Order food and drinks at a local restaurant.",
        "You are a waiter at a restaurant. Take the customer's order.",
    )


def test_a_custom_scenario_gives_the_learners_own_words():
    context = resolve_scenario_context(
        _conversation("custom", "You sell cheese."), StaticScenarioProvider()
    )

    assert context == ("a custom scenario defined by the user", "You sell cheese.")


def test_an_unknown_scenario_gives_an_everyday_scene():
    context = resolve_scenario_context(_conversation("gone"), StaticScenarioProvider())

    assert context == ("an everyday scenario", "a helpful conversation partner")
