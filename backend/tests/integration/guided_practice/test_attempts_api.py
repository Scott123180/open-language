"""012 T122: the real check behind the attempts endpoints (contracts/api.md §4 and §5).

The model is a stub that answers when the test says so. Nothing else is replaced.
"""

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest

from app.main import app
from app.services import factory
from app.services.factory import get_meaning_check, get_meaning_check_llm
from app.services.llm.base import LLMError
from tests.support.scripted_check_llm import Held, ScriptedCheckLLM, judged

SAID = "Quiero dos billetes a Sevilla."
MISSED_WHEN = "Nearly. You didn't say when: tomorrow morning."
NATIVE = "That was in English. Try it in Spanish. A hint can help."
NOT_CHECKED = "Your meaning could not be checked. Your words are kept."
MISHEARD = " It may also have been misheard."
DOWN = LLMError("down", "Ollama is not running. Start it and try again.")
ALL_SAID, NO_WHEN = judged(), judged("tomorrow_morning")
ENDED = (409, "This conversation has ended.")
HARDLY_HEARD = {"input_source": "voice", "transcription_confidence": 0.2}

NOT_ACCEPTED = {
    "missed": (NO_WHEN, "missed", MISSED_WHEN),
    "native": (judged("in_spanish"), "native", NATIVE),
    "failed": (DOWN, "failed", f"{NOT_CHECKED} {DOWN.user_message}"),
    "unreadable": ("not json", "failed", NOT_CHECKED),
}


class Clock:
    """The app's own clock, which a test can push forward."""

    def __init__(self) -> None:
        self.ahead = timedelta()

    def __call__(self) -> datetime:
        return datetime.now(UTC) + self.ahead


@pytest.fixture
def clock(monkeypatch) -> Clock:
    clock = Clock()
    monkeypatch.setattr(factory, "_utc_now", clock)
    return clock


@pytest.fixture
def judge(opened) -> ScriptedCheckLLM:
    judge = ScriptedCheckLLM()
    del app.dependency_overrides[get_meaning_check]
    app.dependency_overrides[get_meaning_check_llm] = lambda: judge
    return judge


@pytest.fixture
def showing(clock, opened, judge):
    """A conversation whose goal can be answered."""
    opened.goal()
    return opened


@pytest.fixture
def requests():
    with ThreadPoolExecutor(max_workers=3) as pool:
        yield pool


@pytest.fixture
def held(showing, judge, requests):
    """An attempt whose check has begun. `answer` lets it end and gives the request's result."""
    waiting = Held(ALL_SAID)
    judge.answers = [waiting]
    sent = requests.submit(showing.attempt, SAID)
    assert waiting.has_started.wait(5)

    def answer(text: str = ALL_SAID) -> dict:
        waiting.answer = text
        waiting.may_finish.set()
        return sent.result(5)

    yield answer
    waiting.may_finish.set()


def _retry(practice, attempt_id: str = "first") -> dict:
    return practice.guided(f"attempts/{attempt_id}/check").json()


def _continue(practice, attempt_id: str = "first") -> dict:
    return practice.guided(f"attempts/{attempt_id}/continue").json()


def _try_again(practice, attempt_id: str = "first") -> dict:
    return practice.guided(f"attempts/{attempt_id}", method="DELETE").json()


# --- results -------------------------------------------------------------------------------


def test_an_attempt_with_every_part_joins(showing, judge):
    judge.answers = [ALL_SAID]

    state = showing.attempt(SAID)

    assert (state["next_step"], state["joined"]["content"]) == ("reply", SAID)
    assert list(state["outcomes"].values()) == ["met"]


@pytest.mark.parametrize("case", NOT_ACCEPTED)
def test_an_attempt_that_is_not_accepted_is_kept_with_the_reason(showing, judge, case):
    answer, attempt_state, feedback = NOT_ACCEPTED[case]
    judge.answers = [answer]

    state = showing.attempt(SAID)

    attempt = state["attempt"]
    assert (state["next_step"], state["joined"]) == ("decide", None)
    assert (attempt["state"], attempt["feedback"]) == (attempt_state, feedback)
    assert (attempt["content"], showing.contents()) == (SAID, ["Buenos días"])


def test_a_miss_marks_its_part_in_the_goal(showing, judge):
    judge.answers = [NO_WHEN]

    state = showing.attempt(SAID)

    [mark] = state["attempt"]["marks"]
    assert state["goal"]["text"][mark["start"] : mark["end"]] == "tomorrow morning"


@pytest.mark.parametrize("case", ["native", "failed", "unreadable"])
def test_nothing_is_marked_without_a_miss(showing, judge, case):
    judge.answers = [NOT_ACCEPTED[case][0]]

    assert showing.attempt(SAID)["attempt"]["marks"] == []


@pytest.mark.parametrize("case", NOT_ACCEPTED)
def test_continue_always_works_after_a_result(showing, judge, case):
    judge.answers = [NOT_ACCEPTED[case][0]]
    showing.attempt(SAID)

    state = _continue(showing)

    assert (state["next_step"], state["joined"]["content"]) == ("reply", SAID)
    assert list(state["outcomes"].values()) == ["continued"]
    assert showing.chat("reply")[-1]["done"] is True


@pytest.mark.parametrize("case", ["missed", "native"])
def test_an_unreviewed_attempt_that_was_hardly_heard_may_be_misheard(showing, judge, case):
    answer, _state, feedback = NOT_ACCEPTED[case]
    judge.answers = [answer]

    state = showing.attempt(SAID, **HARDLY_HEARD)

    assert state["attempt"]["feedback"] == feedback + MISHEARD


@pytest.mark.parametrize(
    ("answer", "how"),
    [(NO_WHEN, {**HARDLY_HEARD, "is_reviewed": True}), (DOWN, HARDLY_HEARD)],
)
def test_a_reviewed_attempt_or_a_failed_check_never_says_misheard(showing, judge, answer, how):
    judge.answers = [answer]

    assert MISHEARD not in showing.attempt(SAID, **how)["attempt"]["feedback"]


def test_a_new_attempt_replaces_the_one_that_was_not_accepted(showing, judge):
    judge.answers = [NO_WHEN, ALL_SAID]
    showing.attempt(SAID)

    state = showing.attempt("Para mañana por la mañana.", attempt_id="second")

    assert state["joined"]["content"] == "Para mañana por la mañana."
    assert showing.contents() == ["Buenos días", "Para mañana por la mañana."]


def test_the_partner_never_hears_of_an_attempt_that_was_replaced(showing, judge):
    judge.answers = [NO_WHEN, ALL_SAID]
    showing.attempt(SAID)
    showing.attempt("Dos, mañana.", attempt_id="second")

    showing.chat("reply")

    assert SAID not in showing.told_to_partner()
    assert "Nearly" not in showing.told_to_partner()


def test_a_redone_attempt_is_checked_against_the_goal_it_answered(showing, judge):
    judge.answers = [ALL_SAID, NO_WHEN]
    said_id = showing.attempt(SAID)["latest_learner_message_id"]
    showing.chat("reply")
    showing.goal()

    state = showing.attempt("Dos billetes.", attempt_id="second", replaces_message_id=said_id)

    assert state["attempt"]["feedback"] == MISSED_WHEN
    [mark] = state["attempt"]["marks"]
    assert state["answered_goal"]["text"][mark["start"] : mark["end"]] == "tomorrow morning"
    assert state["goal"]["text"].startswith("Ask which platform")


def test_a_missed_attempt_stays_readable_when_its_goal_is_withdrawn(showing, judge):
    """A second opening line, from another tab, takes the current goal away."""
    judge.answers = [NO_WHEN]
    showing.attempt(SAID)
    showing.chat("open")
    showing.goal()

    state = showing.state()

    assert (state["next_step"], state["attempt"]["feedback"]) == ("decide", MISSED_WHEN)
    assert _continue(showing)["joined"]["content"] == SAID


# --- Retry ---------------------------------------------------------------------------------


def test_retry_checks_the_same_words_again(showing, judge):
    judge.answers = [DOWN, ALL_SAID]
    showing.attempt(SAID)

    state = _retry(showing)

    assert (state["next_step"], state["joined"]["content"]) == ("reply", SAID)
    assert all(SAID in prompt for prompt in judge.prompts)


def test_retry_has_thirty_seconds_of_its_own(showing, judge, clock, requests, held):
    clock.ahead = timedelta(seconds=31)
    waiting = Held(NO_WHEN)
    judge.answers = [waiting]
    again = requests.submit(_retry, showing)
    assert waiting.has_started.wait(5)

    clock.ahead = timedelta(seconds=60)
    state = showing.state()
    waiting.may_finish.set()

    assert state["next_step"] == "check"
    assert again.result(5)["attempt"]["feedback"] == MISSED_WHEN


def test_the_check_before_a_retry_has_no_say_any_more(showing, judge, clock, held):
    clock.ahead = timedelta(seconds=31)
    judge.answers = [NO_WHEN]
    _retry(showing)

    late = held(ALL_SAID)

    assert (late["joined"], late["attempt"]["feedback"]) == (None, MISSED_WHEN)
    assert showing.contents() == ["Buenos días"]


@pytest.mark.parametrize("case", ["missed", "native"])
def test_retry_of_a_judged_attempt_changes_nothing(showing, judge, case):
    judge.answers = [NOT_ACCEPTED[case][0]]
    before = showing.attempt(SAID)

    assert _retry(showing) == before
    assert len(judge.prompts) == 1


def test_retry_and_continue_while_it_is_checked_change_nothing(showing, judge, held):
    before = showing.state()

    assert before["next_step"] == "check"
    assert _retry(showing) == before
    assert _continue(showing) == before
    assert len(judge.prompts) == 1


def test_retry_of_an_attempt_that_has_gone_changes_nothing(showing, judge):
    judge.answers = [DOWN]
    showing.attempt(SAID)
    before = showing.state()

    assert _retry(showing, "another") == before


def test_an_ended_or_ordinary_chat_has_no_retry(showing, judge):
    judge.answers = [DOWN]
    showing.attempt(SAID)
    showing.end()

    assert showing.guided_refusal("attempts/first/check") == ENDED
    showing.id = showing.start(is_guided=False)
    assert showing.guided_refusal("attempts/first/check") == (404, "Conversation not found")


# --- late results --------------------------------------------------------------------------


@pytest.mark.parametrize("answer", [ALL_SAID, NO_WHEN])
def test_a_result_after_the_deadline_is_a_failed_check(showing, clock, held, answer):
    clock.ahead = timedelta(seconds=31)
    assert showing.state()["attempt"]["state"] == "failed"

    state = held(answer)

    assert (state["next_step"], state["joined"]) == ("decide", None)
    assert (state["attempt"]["state"], state["attempt"]["feedback"]) == ("failed", NOT_CHECKED)
    assert _continue(showing)["joined"]["content"] == SAID


@pytest.mark.parametrize("answer", [ALL_SAID, NO_WHEN])
def test_a_result_after_try_again_changes_nothing(showing, held, answer):
    after = _try_again(showing)

    assert held(answer) == after
    assert (after["next_step"], after["attempt"]) == ("answer", None)
    assert showing.contents() == ["Buenos días"]


@pytest.mark.parametrize("answer", [ALL_SAID, NO_WHEN])
def test_a_result_after_end_chat_changes_nothing(showing, held, answer):
    showing.end()

    state = held(answer)

    assert (state["next_step"], state["attempt"], state["joined"]) == ("none", None, None)
    assert showing.contents() == ["Buenos días"]


def test_a_result_for_an_attempt_that_was_replaced_changes_nothing(showing, judge, held):
    judge.answers = [NO_WHEN]
    showing.attempt("Dos billetes.", attempt_id="second")
    before = showing.state()

    assert held(ALL_SAID) == before
    assert before["attempt"]["content"] == "Dos billetes."


# --- reopening and restarts ----------------------------------------------------------------


@pytest.mark.parametrize("case", NOT_ACCEPTED)
def test_a_reopened_chat_shows_the_result_as_it_was(showing, judge, case):
    judge.answers = [NOT_ACCEPTED[case][0]]
    before = showing.attempt(SAID)

    state = showing.guided("resume").json()

    assert state["attempt"] == before["attempt"]
    assert state["next_step"] == "decide"


def test_a_chat_reopened_during_a_check_gets_its_result(showing, held):
    reopened = showing.guided("resume").json()

    held(NO_WHEN)

    assert (reopened["next_step"], reopened["attempt"]["feedback"]) == ("check", None)
    assert showing.state()["attempt"]["feedback"] == MISSED_WHEN


def test_a_check_lost_in_a_restart_fails_by_time_alone(showing, clock, held):
    """Nothing but the saved row and the clock says so: `held` never answers here."""
    assert showing.state()["next_step"] == "check"

    clock.ahead = timedelta(seconds=30)

    state = showing.state()
    assert (state["next_step"], state["attempt"]["state"]) == ("decide", "failed")
    assert _continue(showing)["next_step"] == "reply"
