"""012 T142: Something else, and the swap row of the state table (FR-035, FR-043, FR-044, FR-067)."""

import pytest

from app.main import app
from app.services.llm.base import LLMError
from tests.support import guided_table as rows
from tests.support.guided_table import ALL_SAID, FIRST, OPENING, PART_MISSING, REDONE, SECOND
from tests.support.scripted_check_llm import judged
from tests.support.scripted_goal_llm import PAYMENT, TICKETS, TOO_VAGUE, goal_answer
from tests.support.watched_once_per_key import watch_waiting

OLD_GOAL = "Ask which platform the first train leaves from."
NEW_GOAL = "Say that you will pay by card."
CLOSED = {"words": [], "start": None, "phrase": None}
FINISH_FIRST = (409, "Finish this attempt first.")
ENDED = (409, "This conversation has ended.")
CHANGED = (409, "The chat has changed. Check it and send again.")
WINDOW = goal_answer("Ask for a seat by the window.", "what: a seat", "where: by the window")


def _refusal(table, goal_id: int | None = None) -> tuple[int, str]:
    goal_id = goal_id or table.chat.state()["goal"]["id"]
    return table.chat.guided_refusal("goal/swap", {"goal_id": goal_id})


def _shown(table) -> str:
    return table.chat.state()["goal"]["text"]


# --- a different goal ----------------------------------------------------------------------


def test_another_goal_for_the_same_line_comes_with_closed_hints(table):
    rows.goal_showing(table)
    before = table.chat.state()

    state = table.swap()

    goal = state["goal"]
    assert (state["next_step"], goal["text"]) == ("answer", NEW_GOAL)
    assert (goal["hints_opened"], goal["hints"]) == (0, CLOSED)
    assert goal["id"] != before["goal"]["id"]
    assert state["last_message_id"] == before["last_message_id"]
    assert table.chat.contents() == [OPENING, FIRST, OPENING]


def test_the_new_goal_is_kept_and_can_be_answered(table):
    rows.goal_showing(table)
    table.swap()

    assert table.resume()["goal"]["text"] == NEW_GOAL
    assert table.accepted("Pago con tarjeta.", "second")["next_step"] == "reply"
    assert NEW_GOAL in table.judge.prompts[-1]


def test_a_swapped_goal_never_comes_back(table):
    rows.goal_showing(table)
    table.swap()
    table.chat.goals.answers = [rows.PLATFORM, PAYMENT, WINDOW]
    with_every_goal = len(table.chat.goals.prompts)

    refused = _refusal(table)
    table.chat.goals.answers = [WINDOW]
    state = table.swap()

    assert refused == (502, "The answer could not be used.")
    assert state["goal"]["text"] == "Ask for a seat by the window."
    for used in (OLD_GOAL, NEW_GOAL):
        assert used in table.chat.goals.prompts[with_every_goal]


def test_a_swapped_goal_is_no_repeat_of_the_next_one_either(table):
    rows.goal_showing(table)
    table.swap()
    table.accepted("Pago con tarjeta.", "second")
    table.chat.chat("reply")
    table.chat.goals.answers = [rows.PLATFORM, WINDOW]

    assert table.chat.goal()["goal"]["text"] == "Ask for a seat by the window."


def test_the_answered_goal_and_the_outcomes_do_not_change(table):
    rows.goal_showing(table)
    before = table.chat.state()

    after = table.swap()

    assert after["answered_goal"] == before["answered_goal"]
    assert after["outcomes"] == before["outcomes"]


# --- failure and refusal -------------------------------------------------------------------


@pytest.mark.parametrize(
    ("answers", "refusal"),
    [
        ([LLMError("down", "Start it.")], (503, "Start it.")),
        ([TOO_VAGUE, TOO_VAGUE], (502, "The answer could not be used.")),
        ([TICKETS, TICKETS], (502, "The answer could not be used.")),
    ],
)
def test_a_failed_swap_keeps_the_goal_and_its_hints(table, answers, refusal):
    rows.goal_showing(table)
    before = table.chat.state()
    table.chat.goals.answers = [*answers, PAYMENT]

    assert _refusal(table) == refusal
    assert table.chat.state() == before
    assert table.swap()["goal"]["text"] == NEW_GOAL


@pytest.mark.parametrize("row", ["checking", "missed", "native", "check_failed", "redo_missed"])
def test_a_goal_is_not_swapped_while_an_attempt_is_pending(table, row):
    getattr(rows, row)(table)
    calls = len(table.chat.goals.prompts)

    assert _refusal(table) == FINISH_FIRST
    assert len(table.chat.goals.prompts) == calls


def test_a_goal_that_is_no_longer_current_changes_nothing(table):
    rows.goal_showing(table)
    old_id = table.chat.state()["goal"]["id"]
    after = table.swap()
    calls = len(table.chat.goals.prompts)

    assert table.swap(old_id) == after
    assert len(table.chat.goals.prompts) == calls


def test_a_goal_that_is_no_longer_current_is_no_refusal_during_an_attempt(table):
    rows.goal_showing(table)
    old_id = table.chat.state()["goal"]["id"]
    table.swap()
    table.judged(rows.IN_ENGLISH)

    assert table.swap(old_id)["next_step"] == "decide"


def test_a_goal_of_another_chat_is_not_found(table):
    rows.goal_showing(table)
    goal_id = table.chat.state()["goal"]["id"]
    table.chat.id = table.chat.start()

    assert _refusal(table, goal_id) == (404, "Goal not found")


def test_an_ended_or_ordinary_chat_has_no_swap(table):
    rows.goal_showing(table)
    goal_id = table.chat.state()["goal"]["id"]
    table.chat.end()
    assert _refusal(table, goal_id) == ENDED

    table.chat.id = table.chat.start(is_guided=False)
    assert _refusal(table, goal_id) == (404, "Conversation not found")


# --- while a swap is being made ------------------------------------------------------------


def test_two_presses_at_once_make_one_new_goal(table):
    someone_waits = watch_waiting(app)
    rows.goal_showing(table)
    goal_id = table.chat.state()["goal"]["id"]
    table.begin_swap()
    calls = len(table.chat.goals.prompts)
    second = table.pool.submit(table.swap, goal_id)
    has_waited = someone_waits.wait(2)

    first = table.release()

    assert has_waited
    assert first["goal"] == second.result(5)["goal"]
    assert first["goal"]["text"] == NEW_GOAL
    assert len(table.chat.goals.prompts) == calls


def test_a_second_press_makes_no_goal_for_an_attempt_sent_meanwhile(table):
    someone_waits = watch_waiting(app)
    rows.swap_being_made(table)
    second = table.pool.submit(table.swap)
    assert someone_waits.wait(2)
    table.judged(PART_MISSING)
    calls = len(table.chat.goals.prompts)

    table.release()

    assert second.result(5)["next_step"] == "decide"
    assert len(table.chat.goals.prompts) == calls


def test_the_old_goal_can_be_answered_which_drops_the_swap(table):
    rows.swap_being_made(table)

    state = table.accepted(SECOND, "second")
    after_swap = table.release()

    assert state["next_step"] == after_swap["next_step"] == "reply"
    assert after_swap["answered_goal"]["text"] == OLD_GOAL
    assert after_swap["goal"] is None


def test_an_attempt_that_waits_for_the_learner_drops_the_swap(table):
    rows.swap_being_made(table)
    table.judged(PART_MISSING)

    state = table.release()

    assert (state["next_step"], state["goal"]["text"]) == ("decide", OLD_GOAL)
    assert state["goal"]["hints_opened"] == 1


@pytest.mark.parametrize("is_redo", [False, True])
def test_an_attempt_that_came_and_went_drops_the_swap(table, is_redo):
    """Try again, or Cancel in a redo: the learner has gone on with the old goal."""
    rows.swap_being_made(table)
    if is_redo:
        table.redo(judged("tomorrow_morning"))
        table.cancel("redo")
    else:
        table.judged(PART_MISSING)
        table.cancel("second")

    state = table.release()

    assert (state["next_step"], state["goal"]["text"]) == ("answer", OLD_GOAL)
    assert state["goal"]["hints_opened"] == 1


def test_a_swap_after_a_cancelled_check_whose_model_still_works(table):
    rows.checking(table)
    table.cancel("second")

    assert table.swap()["goal"]["text"] == NEW_GOAL
    table.release()
    assert _shown(table) == NEW_GOAL


def test_a_redo_opened_during_a_swap_changes_nothing_until_it_is_sent(table):
    rows.swap_being_made(table)

    state = table.release()

    assert state["goal"]["text"] == NEW_GOAL
    assert table.cancel()["goal"]["text"] == NEW_GOAL


def test_a_redo_sent_during_a_swap_drops_it(table):
    rows.swap_being_made(table)
    table.redo(ALL_SAID)

    state = table.release()

    assert (state["next_step"], state["goal"]) == ("reply", None)
    assert table.chat.contents() == [OPENING, REDONE]


def test_a_swapped_goal_goes_with_its_line_in_a_redo(table):
    rows.goal_showing(table)
    table.swap()
    table.redo(ALL_SAID)
    table.chat.chat("reply")
    calls = len(table.chat.goals.prompts)
    table.chat.goals.answers = [rows.PLATFORM]

    state = table.chat.goal()

    assert state["goal"]["text"] == OLD_GOAL
    assert OLD_GOAL not in table.chat.goals.prompts[calls]


def test_a_reload_during_a_swap_shows_one_goal_or_the_other(table):
    rows.swap_being_made(table)

    at_once = table.resume()
    table.release()

    after = table.chat.state()
    assert (at_once["next_step"], at_once["goal"]["text"]) == ("answer", OLD_GOAL)
    assert after["next_step"] == "answer"
    assert after["goal"]["text"] in (OLD_GOAL, NEW_GOAL)


def test_a_swap_whose_answer_was_lost_is_in_the_state(table):
    rows.swap_being_made(table)

    table.release()

    assert _shown(table) == NEW_GOAL


@pytest.mark.parametrize("is_redo", [False, True])
def test_an_attempt_from_before_a_swap_that_the_learner_did_not_see_is_refused(table, is_redo):
    rows.goal_showing(table)
    known = table.chat.state()
    redone_id = known["latest_learner_message_id"] if is_redo else None
    table.swap()
    after_swap = table.chat.state()
    checks = len(table.judge.prompts)
    body = table.chat.attempt_body(SECOND, attempt_id="late", replaces_message_id=redone_id)

    refused = table.chat.guided_refusal("attempts", {**body, "round": known["round"]})

    assert refused == CHANGED
    assert table.chat.state() == after_swap
    assert len(table.judge.prompts) == checks
    sent_again = table.accepted("Pago con tarjeta.", "again", replaces_message_id=redone_id)
    assert sent_again["next_step"] == "reply"


def test_a_press_that_waited_for_the_swap_learns_the_new_round(table):
    someone_waits = watch_waiting(app)
    rows.swap_being_made(table)
    second = table.pool.submit(table.swap)
    assert someone_waits.wait(2)

    first = table.release()

    assert first["round"] == second.result(5)["round"] == table.chat.state()["round"]


def test_hints_of_the_new_goal_open_after_a_swap(table):
    rows.goal_showing(table)
    round_number = table.swap()["round"]
    table.chat.goals.answers = [rows.PLATFORM_HINTS]

    state = table.hint(1)

    assert (state["goal"]["hints_opened"], state["round"]) == (1, round_number)


def test_a_failed_swap_leaves_the_round_so_the_old_goal_can_be_answered(table):
    rows.goal_showing(table)
    round_number = table.chat.state()["round"]
    table.chat.goals.answers = [LLMError("down", "Start it.")]
    _refusal(table)

    assert table.accepted(SECOND, "second", round=round_number)["next_step"] == "reply"


def test_end_chat_during_a_swap_throws_it_away(table):
    rows.swap_being_made(table)
    table.chat.end()

    state = table.release()

    assert (state["next_step"], state["goal"]) == ("none", None)


def test_hints_made_for_the_old_goal_stay_with_it(table):
    rows.hint_being_made(table)
    goal_id = table.chat.state()["goal"]["id"]
    table.chat.goals.answers = [rows.PLATFORM_HINTS, PAYMENT]
    swapping = table.pool.submit(table.swap, goal_id)

    table.release()

    assert swapping.result(5)["goal"]["hints"] == CLOSED
    assert table.chat.state()["goal"]["hints_opened"] == 0
