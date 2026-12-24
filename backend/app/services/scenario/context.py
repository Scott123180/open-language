"""The scene of a conversation, as every prompt about it describes it."""

from app.services.scenario.base import ScenarioProvider
from app.services.storage.base import ConversationRecord


def resolve_scenario_context(
    conversation: ConversationRecord, provider: ScenarioProvider
) -> tuple[str, str]:
    """Return (scenario_description, character_description) for building the system prompt."""
    if conversation.custom_prompt:
        return "a custom scenario defined by the user", conversation.custom_prompt
    all_scenarios = provider.get_all()
    scenario = next((s for s in all_scenarios if s.id == conversation.scenario_id), None)
    if scenario is not None:
        return scenario.description, scenario.ai_context_prompt
    return "an everyday scenario", "a helpful conversation partner"
