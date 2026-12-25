"""012 T134: redoing the latest answer with its own goal (FR-013, FR-019, FR-021, FR-064, FR-065)."""

import pytest

from app.config import get_settings
from app.main import app
from app.models.learning_tool_result import LearningToolResult, ToolType
from app.services.factory import get_structured_llm
from tests.integration.conversation_levels.level_harness import wait_until
from tests.support import guided_table as rows
from tests.support.guided_table import ALL_SAID, FIRST, OPENING, REDONE, SECOND
from tests.support.scripted_check_llm import judged
from tests.support.scripted_summary_llm import ScriptedSummaryLLM

FIRST_GOAL = "Say that you want two tickets to Seville for tomorrow morning."
NEWER_GOAL = "Ask which platform the first train leaves from."
ONLY_IN_THE_REPLY = "Quedan asientos junto a la ventanilla"


def _audio_of(message_id: int):
    return get_settings().tts_cache_dir / f"{message_id}.wav"


def test_the_answered_goal_comes_with_the_hints_that_were_open(table):
    rows.goal_showing(table)

    state = table.chat.state()

    answered = state["answered_goal"]
    assert (answered["text"], answered["hints_opened"]) == (FIRST_GOAL, 2)
    assert answered["hints"]["start"] == "Quiero dos billetes…"
    assert (state["goal"]["text"], state["goal"]["hints_opened"]) == (NEWER_GOAL, 1)


def test_a_redo_is_checked_against_the_goal_it_answered(table):
    rows.goal_showing(table)

    state = table.redo(judged("tomorrow_morning"))

    assert FIRST_GOAL in table.judge.prompts[-1]
    assert state["attempt"]["feedback"].endswith("when: tomorrow morning.")


@pytest.mark.parametrize("outcome", ["met", "continued"])
def test_the_old_exchange_and_the_newer_goal_go_when_the_new_version_joins(table, outcome):
    rows.goal_showing(table)
    before = table.chat.state()

    if outcome == "met":
        state = table.redo(ALL_SAID)
    else:
        table.redo(judged("tomorrow_morning"))
        state = table.press("continue", "redo")

    message_id = state["latest_learner_message_id"]
    old_ids = [before["latest_learner_message_id"], before["last_message_id"]]
    assert state["joined"]["withdrawn_message_ids"] == old_ids
    assert table.chat.contents() == [OPENING, REDONE]
    assert (state["next_step"], state["goal"]) == ("reply", None)
    assert state["outcomes"] == {str(message_id): outcome}


def test_the_same_goal_is_met_again(table):
    rows.goal_showing(table)
    goal_id = table.chat.state()["answered_goal"]["id"]

    answered = table.redo(ALL_SAID)["answered_goal"]

    assert (answered["id"], answered["hints_opened"]) == (goal_id, 2)


def test_the_next_goal_follows_the_new_reply_and_nothing_withdrawn_is_told(table):
    table.exchange()
    table.chat.partner.tokens = (ONLY_IN_THE_REPLY,)
    table.chat.goal()
    table.accepted(SECOND, "second")
    table.chat.chat("reply")
    table.chat.goal()
    table.chat.partner.tokens = ("¿Ida y ", "vuelta?")
    sessions, prompts = len(table.chat.partner.opened), len(table.chat.goals.prompts)
    table.redo(ALL_SAID, "¿Y el andén?")

    table.chat.chat("reply")
    table.chat.goals.answers = [rows.PAYMENT]
    state = table.chat.goal()

    [prompt] = table.chat.goals.prompts[prompts:]
    [session] = table.chat.partner.opened[sessions:]
    told = [turn.content for turn in session.history]
    told += [turn.content for turns, _guidance in session.replies for turn in turns]
    assert (state["next_step"], "¿Ida y vuelta?" in prompt) == ("answer", True)
    assert told == [OPENING, FIRST, OPENING, "¿Y el andén?"]
    for withdrawn in (SECOND, ONLY_IN_THE_REPLY, "pay by card"):
        assert withdrawn not in prompt


def test_the_audio_of_the_old_exchange_is_deleted_after_the_join(table):
    rows.goal_showing(table)
    before = table.chat.state()
    reply_id = before["last_message_id"]
    wait_until(lambda: table.chat.conversations.get_message(reply_id).tts_audio_path)
    opening_id = table.chat.conversations.get_messages(table.chat.id)[0].id

    table.redo(judged("tomorrow_morning"))
    assert _audio_of(reply_id).exists()
    table.press("continue", "redo")

    assert not _audio_of(reply_id).exists()
    assert _audio_of(opening_id).exists()


def test_audio_that_cannot_be_deleted_does_not_look_like_a_failed_redo(table, monkeypatch):
    rows.goal_showing(table)

    def refuse(_message_id):
        raise PermissionError("read-only folder")

    monkeypatch.setattr("app.conversation_turns.speech.discard_speech", refuse)

    assert table.redo(ALL_SAID)["joined"]["content"] == REDONE


def test_what_hangs_on_the_old_exchange_goes_with_it(table):
    rows.goal_showing(table)
    before = table.chat.state()
    for message_id in (before["latest_learner_message_id"], before["last_message_id"]):
        table.chat.conversations.get_or_create_learning_result(
            message_id, ToolType.TRANSLATION.value, None, lambda: "old"
        )

    table.redo(ALL_SAID)

    with table.chat.sessions() as session:
        assert session.query(LearningToolResult).count() == 0


def test_a_summary_after_a_redo_knows_only_the_new_version(table):
    rows.goal_showing(table)
    summary = ScriptedSummaryLLM()
    app.dependency_overrides[get_structured_llm] = lambda: summary
    path = f"/api/conversations/{table.chat.id}/summary"
    table.chat.client.get(path)
    table.redo(ALL_SAID)

    assert table.chat.client.get(path).status_code == 200

    assert REDONE in summary.last_prompt
    assert FIRST not in summary.last_prompt


def test_a_message_whose_reply_failed_can_be_redone(table):
    rows.reply_failed(table)
    failed_id = table.chat.state()["latest_learner_message_id"]

    state = table.redo(ALL_SAID, "¿Qué andén es?")

    assert state["joined"]["withdrawn_message_ids"] == [failed_id]
    assert table.chat.contents() == [OPENING, FIRST, OPENING, "¿Qué andén es?"]
    assert table.chat.chat("reply")[-1]["done"] is True


def test_a_redone_message_can_be_redone_without_limit(table):
    rows.goal_showing(table)
    for words in ("Uno.", "Dos.", "Tres."):
        table.redo(ALL_SAID, words)
        table.chat.chat("reply")

    assert table.chat.contents() == [OPENING, "Tres.", OPENING]
    assert table.chat.state()["answered_goal"]["text"] == FIRST_GOAL


def test_an_older_message_cannot_be_redone(table):
    rows.goal_showing(table)
    first_id = table.chat.state()["latest_learner_message_id"]
    table.accepted(SECOND, "second")
    table.chat.chat("reply")
    body = table.chat.attempt_body(REDONE, attempt_id="redo", replaces_message_id=first_id)

    refusal = table.chat.guided_refusal("attempts", body)

    assert refusal == (409, "Only your latest message can be redone.")


def test_a_reopened_chat_never_shows_the_old_version_again(table):
    rows.redo_accepted(table)
    table.chat.chat("reply")

    state = table.resume()

    assert state["answered_goal"]["text"] == FIRST_GOAL
    assert table.chat.contents() == [OPENING, REDONE, OPENING]
