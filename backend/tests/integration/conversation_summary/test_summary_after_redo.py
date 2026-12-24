"""012 T054: a Summary never tells of a withdrawn exchange (FR-022, research R5)."""

import pytest

from tests.integration.conversation_summary.conftest import summary_of
from tests.support.podcast_harness import post_stream
from tests.support.scripted_summary_llm import ScriptedSummaryLLM

WITHDRAWN = "Quiero cien billetes"
NEW = "Quiero dos billetes"


class RedoneWhileWriting(ScriptedSummaryLLM):
    """Runs `meanwhile` once, after the model was asked and before it answers."""

    meanwhile = None

    def chat_json(self, messages, schema) -> str:
        reply = super().chat_json(messages, schema)
        action, self.meanwhile = self.meanwhile, None
        if action is not None:
            action()
        return reply


@pytest.fixture
def summary_llm() -> RedoneWhileWriting:
    return RedoneWhileWriting()


def _say(harness, conversation_id: int, content: str, **body) -> int:
    payload = {"content": content, "input_source": "keyboard", **body}
    return post_stream(harness.client, f"/api/chat/{conversation_id}/message", payload)[0][
        "message_id"
    ]


@pytest.fixture
def role_play(summary_client) -> tuple[int, int]:
    """(conversation, the message that will be redone)."""
    body = {"scenario_id": "order-at-restaurant"}
    conversation_id = summary_client.client.post("/api/conversations", json=body).json()["id"]
    _say(summary_client, conversation_id, "Hola")
    return conversation_id, _say(summary_client, conversation_id, WITHDRAWN)


def _assert_rewritten_without_the_withdrawn(harness, llm, conversation_id: int) -> None:
    body = summary_of(harness, conversation_id).json()

    assert len(llm.calls) == 2
    assert WITHDRAWN not in llm.last_prompt
    assert "Hola" in llm.last_prompt and NEW in llm.last_prompt
    assert body["up_to_message_id"] == harness.conversations.get_messages(conversation_id)[-1].id


def test_the_saved_summary_is_not_served_after_a_redo(summary_client, summary_llm, role_play):
    conversation_id, said_id = role_play
    summary_of(summary_client, conversation_id)

    _say(summary_client, conversation_id, NEW, replaces_message_id=said_id)

    _assert_rewritten_without_the_withdrawn(summary_client, summary_llm, conversation_id)


def test_a_summary_written_during_the_redo_is_not_served(summary_client, summary_llm, role_play):
    conversation_id, said_id = role_play
    summary_llm.meanwhile = lambda: _say(
        summary_client, conversation_id, NEW, replaces_message_id=said_id
    )
    summary_of(summary_client, conversation_id)

    _assert_rewritten_without_the_withdrawn(summary_client, summary_llm, conversation_id)
