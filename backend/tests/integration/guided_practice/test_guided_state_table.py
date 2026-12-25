"""012 T135: every state of a guided chat and every way out (data-model §6, both tables).

Each class or parameter is a cell. "Redo pressed" and "Not offered" are the client's to show; the
server's part is what the state says and which sends it takes. The swap row comes with the swap.
"""

import pytest
from sqlalchemy import select

from app.database import Base
from app.main import app
from app.models.message import Message, MessageRole
from tests.integration.conversation_levels.level_harness import wait_until
from tests.support import guided_table as rows
from tests.support.guided_table import (
    ALL_SAID,
    FIRST,
    OPENING,
    PART_MISSING,
    REDONE,
    SECOND,
)
from tests.support.scripted_check_llm import judged
from tests.support.watched_once_per_key import watch_waiting

REPLY = OPENING
OLD_EXCHANGE = [OPENING, FIRST, REPLY]
BUSY = (409, "A reply is still on its way. Wait for it to finish.")
ENDED = (409, "This conversation has ended.")
OPEN_REDOS = ["redo_open", "redo_checking", "redo_missed", "redo_native", "redo_failed"]


def _enter(table, row) -> None:
    getattr(rows, row)(table)


def _without_counters(state: dict) -> dict:
    return {key: value for key, value in state.items() if key not in ("state_number", "round")}


def _saved_rows(table) -> dict[str, list]:
    """Every row of every table, so that a write anywhere shows."""
    with table.chat.sessions() as session:
        return {
            name: session.execute(select(saved)).all()
            for name, saved in Base.metadata.tables.items()
        }


def _has_unspoken_line(table) -> bool:
    """A worker thread speaks each partner line and saves the file's path in its own time."""
    unspoken = select(Message.id).where(
        Message.role == MessageRole.ASSISTANT, Message.tts_audio_path.is_(None)
    )
    with table.chat.sessions() as session:
        return session.execute(unspoken).first() is not None


# --- the way forward -----------------------------------------------------------------------


@pytest.mark.parametrize("row", ["opening_arriving", "opening_failed"])
def test_an_opening_leads_to_a_goal_also_after_a_failure(table, row):
    _enter(table, row)
    if row == "opening_failed":
        table.chat.chat("open")

    table.release()

    assert table.chat.goal()["next_step"] == "answer"


@pytest.mark.parametrize("row", ["goal_being_written", "goal_failed"])
def test_a_goal_comes_also_after_a_failure(table, row):
    _enter(table, row)

    table.release()

    assert table.chat.goal()["goal"]["text"].startswith("Ask which platform")


def test_a_showing_goal_can_be_answered_or_helped(table):
    rows.goal_showing(table)

    assert table.hint(2)["goal"]["hints_opened"] == 2
    assert table.accepted(SECOND, "second")["next_step"] == "reply"


def test_a_message_can_be_sent_while_a_hint_is_made(table):
    rows.hint_being_made(table)

    state = table.accepted(SECOND, "second")

    assert state["next_step"] == "reply"
    assert table.release()["answered_goal"]["hints_opened"] == 1


@pytest.mark.parametrize(
    ("answer", "next_step"),
    [(ALL_SAID, "reply"), (PART_MISSING, "decide"), (rows.IN_ENGLISH, "decide")],
)
def test_a_check_ends_in_a_step(table, answer, next_step):
    rows.goal_showing(table)
    table.begin_check(table.judged, answer)

    assert table.release()["next_step"] == next_step


@pytest.mark.parametrize("row", ["missed", "native", "check_failed"])
@pytest.mark.parametrize("way", ["continue", "new attempt", "try again"])
def test_an_attempt_that_was_not_accepted_leaves_three_ways(table, row, way):
    _enter(table, row)

    if way == "continue":
        assert table.press("continue", "second")["next_step"] == "reply"
    elif way == "new attempt":
        assert table.accepted("Otra vez.", "third")["next_step"] == "reply"
    else:
        assert table.cancel("second")["next_step"] == "answer"


def test_a_failed_check_can_be_retried(table):
    rows.check_failed(table)
    table.judge.answers = [ALL_SAID]

    assert table.press("check", "second")["next_step"] == "reply"


def test_a_reply_leads_to_the_next_goal(table):
    rows.reply_arriving(table)

    table.release()

    assert table.chat.goal()["goal"]["text"] == "Say that you will pay by card."


def test_a_failed_reply_can_be_retried(table):
    rows.reply_failed(table)

    assert table.chat.chat("reply")[-1]["done"] is True


def test_an_ended_chat_has_nothing_to_do(table):
    rows.ended(table)

    state = table.chat.state()

    assert (state["next_step"], state["goal"], state["answered_goal"]) == ("none", None, None)


# --- reload, and a connection that is lost -------------------------------------------------

AFTER_RELOAD = {
    "opening_arriving": "open",
    "opening_failed": "open",
    "goal_being_written": "goal",
    "goal_failed": "goal",
    "goal_showing": "answer",
    "hint_being_made": "answer",
    "checking": "check",
    "missed": "decide",
    "native": "decide",
    "check_failed": "decide",
    "reply_arriving": "reply",
    "reply_failed": "reply",
    "ended": "none",
}


@pytest.mark.parametrize(("row", "next_step"), AFTER_RELOAD.items())
def test_a_reload_finds_the_chat_as_it_was(table, row, next_step):
    _enter(table, row)
    before = table.chat.state()

    after = table.resume()

    assert after["next_step"] == next_step
    assert _without_counters(after) == _without_counters(before)


AFTER_THE_LOST_REQUEST = {
    "opening_arriving": "goal",
    "goal_being_written": "answer",
    "hint_being_made": "answer",
    "checking": "reply",
    "reply_arriving": "goal",
}


@pytest.mark.parametrize(("row", "next_step"), AFTER_THE_LOST_REQUEST.items())
def test_a_request_whose_answer_was_lost_still_has_its_effect(table, row, next_step):
    _enter(table, row)

    table.release()

    assert table.chat.state()["next_step"] == next_step


@pytest.mark.parametrize("row", [*AFTER_RELOAD, *OPEN_REDOS])
def test_reading_the_state_changes_nothing_that_is_saved(table, row):
    _enter(table, row)
    wait_until(lambda: not _has_unspoken_line(table))
    before = _saved_rows(table)

    table.chat.state()

    assert _saved_rows(table) == before


def test_a_reload_joins_the_goal_that_is_being_written(table):
    someone_waits = watch_waiting(app)
    rows.goal_being_written(table)
    calls = len(table.chat.goals.prompts)
    table.resume()
    asked_again = table.pool.submit(table.chat.goal)
    has_waited = someone_waits.wait(2)

    table.release()

    assert has_waited
    assert asked_again.result(5)["next_step"] == "answer"
    assert len(table.chat.goals.prompts) == calls


def test_a_reload_keeps_the_hints_that_were_open(table):
    rows.goal_showing(table)

    assert table.resume()["goal"]["hints_opened"] == 1


# --- Redo pressed --------------------------------------------------------------------------


@pytest.mark.parametrize(
    "row", ["goal_being_written", "goal_failed", "goal_showing", "hint_being_made", "reply_failed"]
)
def test_the_latest_message_can_be_redone(table, row):
    _enter(table, row)
    said = table.chat.contents()

    state = table.redo(PART_MISSING if row == "reply_failed" else judged("tomorrow_morning"))

    assert (state["next_step"], state["attempt"]["state"]) == ("decide", "missed")
    assert table.chat.contents() == said


@pytest.mark.parametrize("row", ["opening_arriving", "opening_failed"])
def test_an_opening_has_no_message_to_redo(table, row):
    _enter(table, row)

    state = table.chat.state()

    assert (state["latest_learner_message_id"], state["answered_goal"]) == (None, None)


def test_a_hint_that_is_ready_after_a_redo_was_sent_is_saved_for_its_goal(table):
    rows.hint_being_made(table)
    table.redo(judged("tomorrow_morning"))
    before = table.chat.state()

    table.release()

    after = table.chat.state()
    assert (before["goal"]["hints_opened"], after["goal"]["hints_opened"]) == (0, 1)
    assert after["goal"]["id"] == before["goal"]["id"]
    assert (after["next_step"], after["answered_goal"]["hints_opened"]) == ("decide", 2)


@pytest.mark.parametrize("row", ["checking", "missed", "native", "check_failed"])
def test_a_pending_attempt_says_that_redo_is_not_offered(table, row):
    _enter(table, row)

    state = table.chat.state()

    assert state["next_step"] in ("check", "decide")
    assert state["attempt"]["replaces_message_id"] is None


@pytest.mark.parametrize(("row", "refusal"), [("reply_arriving", BUSY), ("ended", ENDED)])
def test_a_redo_is_refused_while_a_reply_arrives_and_after_the_end(table, row, refusal):
    _enter(table, row)
    redone_id = table.chat.state()["latest_learner_message_id"]
    body = table.chat.attempt_body(REDONE, replaces_message_id=redone_id)

    assert table.chat.guided_refusal("attempts", body) == refusal


# --- while a redo is open ------------------------------------------------------------------


@pytest.mark.parametrize("row", OPEN_REDOS)
def test_the_old_exchange_stays_while_a_redo_is_open(table, row):
    _enter(table, row)

    state = table.chat.state()

    assert table.chat.contents() == OLD_EXCHANGE
    assert state["answered_goal"]["hints_opened"] == 2
    assert state["goal"]["text"].startswith("Ask which platform")


def test_an_open_redo_can_be_sent_or_get_a_hint(table):
    rows.redo_open(table)

    assert table.hint(3, "answered_goal")["answered_goal"]["hints_opened"] == 3
    assert table.redo(ALL_SAID)["joined"]["content"] == REDONE


@pytest.mark.parametrize(
    ("answer", "next_step"), [(ALL_SAID, "reply"), (judged("tomorrow_morning"), "decide")]
)
def test_the_check_of_a_redo_ends_in_a_step(table, answer, next_step):
    rows.goal_showing(table)
    table.begin_check(table.redo, answer)

    assert table.release()["next_step"] == next_step


@pytest.mark.parametrize("row", ["redo_missed", "redo_native", "redo_failed"])
@pytest.mark.parametrize("way", ["continue", "new attempt", "try again"])
def test_a_redo_that_was_not_accepted_leaves_three_ways(table, row, way):
    _enter(table, row)

    if way == "continue":
        state = table.press("continue", "redo")
    elif way == "new attempt":
        state = table.redo(ALL_SAID, "Dos, mañana.")
    else:
        state = table.cancel()

    if way == "try again":
        assert (state["next_step"], table.chat.contents()) == ("answer", OLD_EXCHANGE)
    else:
        assert (state["next_step"], len(table.chat.contents())) == ("reply", 2)


def test_a_failed_check_of_a_redo_can_be_retried(table):
    rows.redo_failed(table)
    table.judge.answers = [ALL_SAID]

    state = table.press("check", "redo")

    assert (state["next_step"], state["joined"]["content"]) == ("reply", REDONE)


@pytest.mark.parametrize("way_out", ["cancel", "resume"])
@pytest.mark.parametrize("row", OPEN_REDOS)
def test_cancel_and_reload_bring_back_the_newer_goal(table, row, way_out):
    _enter(table, row)

    state = getattr(table, way_out)()

    assert (state["next_step"], state["attempt"]) == ("answer", None)
    assert (state["goal"]["hints_opened"], state["answered_goal"]["hints_opened"]) == (1, 2)
    table.release()
    assert _without_counters(table.chat.state()) == _without_counters(state)
    assert table.chat.contents() == OLD_EXCHANGE


@pytest.mark.parametrize(
    ("row", "still_to_do"), [("reply_failed", "reply"), ("goal_failed", "goal")]
)
def test_a_cancelled_redo_goes_back_to_what_had_failed(table, row, still_to_do):
    _enter(table, row)
    said = table.chat.contents()
    table.redo(PART_MISSING if row == "reply_failed" else judged("tomorrow_morning"))

    state = table.cancel()

    assert (state["next_step"], state["attempt"]) == (still_to_do, None)
    assert table.chat.contents() == said


@pytest.mark.parametrize("way_out", ["cancel", "resume"])
def test_an_accepted_redo_cannot_be_taken_back(table, way_out):
    rows.redo_accepted(table)

    state = getattr(table, way_out)()

    assert state["next_step"] == "reply"
    assert table.chat.contents() == [OPENING, REDONE]


@pytest.mark.parametrize("row", ["redo_missed", "redo_native", "redo_failed"])
def test_a_judged_redo_whose_answer_was_lost_is_in_the_state(table, row):
    _enter(table, row)

    state = table.chat.state()

    assert (state["next_step"], state["attempt"]["attempt_id"]) == ("decide", "redo")
    assert state["attempt"]["replaces_message_id"] == state["latest_learner_message_id"]


def test_a_redo_that_joined_unheard_shows_as_a_newer_message(table):
    rows.goal_showing(table)
    known = table.chat.state()["latest_learner_message_id"]
    table.begin_check(table.redo)
    pending = table.chat.state()

    table.release()

    state = table.chat.state()
    assert (pending["next_step"], pending["attempt"]["attempt_id"]) == ("check", "redo")
    assert state["latest_learner_message_id"] > known
    assert (state["next_step"], state["attempt"]) == ("reply", None)


# --- what may cross ------------------------------------------------------------------------


@pytest.mark.parametrize("ends_first", ["goal", "cancel"])
def test_a_redo_cancelled_while_the_next_goal_is_written_shows_what_is_true_now(table, ends_first):
    rows.goal_being_written(table)
    table.redo(judged("tomorrow_morning"))
    if ends_first == "goal":
        table.release()
        assert table.chat.state()["next_step"] == "decide"

    after_cancel = table.cancel()
    table.release()

    assert after_cancel["next_step"] == ("answer" if ends_first == "goal" else "goal")
    assert table.chat.state()["goal"]["text"].startswith("Ask which platform")


def test_a_goal_that_ends_after_a_redo_joined_is_thrown_away(table):
    rows.goal_being_written(table)
    table.redo(ALL_SAID)

    state = table.release()

    assert (state["next_step"], state["goal"]) == ("reply", None)
    assert table.chat.contents() == [OPENING, REDONE]


@pytest.mark.parametrize("row", ["checking", "redo_checking"])
def test_hints_open_after_a_cancelled_check_whose_model_still_works(table, row):
    _enter(table, row)
    table.cancel("redo" if row == "redo_checking" else "second")

    assert table.hint(2)["goal"]["hints_opened"] == 2


@pytest.mark.parametrize("way_out", ["cancel", "resume"])
def test_a_redo_that_arrives_after_its_cancel_is_refused(table, way_out):
    rows.goal_showing(table)
    redone_id = table.chat.state()["latest_learner_message_id"]
    late = table.chat.attempt_body(REDONE, attempt_id="redo", replaces_message_id=redone_id)
    getattr(table, way_out)()

    refusal = table.chat.guided_refusal("attempts", late)

    assert refusal == (409, "The chat has changed. Check it and send again.")
    assert table.chat.contents() == OLD_EXCHANGE


STAYS_AFTER_THE_END = {
    "opening_arriving": [],
    "goal_being_written": OLD_EXCHANGE,
    "hint_being_made": OLD_EXCHANGE,
    "checking": OLD_EXCHANGE,
    "redo_checking": OLD_EXCHANGE,
}


@pytest.mark.parametrize(("row", "contents"), STAYS_AFTER_THE_END.items())
def test_end_chat_during_a_call_ends_the_chat_at_once_and_for_good(table, row, contents):
    _enter(table, row)

    table.chat.end()
    at_once = table.chat.state()
    table.release()

    state = table.chat.state()
    assert at_once["next_step"] == state["next_step"] == "none"
    assert (state["goal"], state["attempt"]) == (None, None)
    assert table.chat.contents() == contents


@pytest.mark.parametrize(
    "row", ["missed", "native", "check_failed", "redo_missed", "redo_native", "redo_failed"]
)
def test_an_attempt_that_waited_for_a_decision_can_never_join_an_ended_chat(table, row):
    _enter(table, row)
    attempt_id = table.chat.state()["attempt"]["attempt_id"]

    table.chat.end()

    state = table.chat.state()
    assert (state["next_step"], state["goal"], state["attempt"]) == ("none", None, None)
    assert table.chat.guided_refusal(f"attempts/{attempt_id}/continue") == ENDED
    assert table.chat.contents() == OLD_EXCHANGE


def test_end_chat_during_a_reply_keeps_what_was_said(table):
    rows.reply_arriving(table)

    table.chat.end()
    table.release()

    assert table.chat.state()["next_step"] == "none"
    assert table.chat.contents()[: len(OLD_EXCHANGE) + 1] == [*OLD_EXCHANGE, SECOND]
