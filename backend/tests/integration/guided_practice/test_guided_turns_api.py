"""012 T083: attempts, the partner's reply and what stays apart from the dialogue (api §3, §4)."""

import asyncio
import threading
from concurrent.futures import ThreadPoolExecutor

import pytest

from app.guided_practice.models import AttemptState
from app.guided_practice.services.meaning_check import MeaningCheck
from app.guided_practice.services.storage import CheckResult
from app.main import app
from app.services.factory import get_meaning_check, get_turn_locks
from app.services.llm.base import LLMError
from tests.integration.conversation_levels.level_harness import wait_until
from tests.support.leaving_client import BEFORE_ANY_FRAME, LeavingClient, post_and_leave
from tests.support.scripted_summary_llm import ScriptedSummaryLLM

BUSY = "A reply is still on its way. Wait for it to finish."
ENDED = "This conversation has ended."
CHANGED = "The chat has changed. Check it and send again."
NO_GOAL = "There is no goal to answer yet."
NO_MESSAGE = "There is no message to answer."
SUPERSEDED = {"done": True, "message_id": None, "is_superseded": True}
SAID = "Dos billetes, por favor."


class WaitingCheck(MeaningCheck):
    """Judges only when the test says so."""

    def __init__(self, result: CheckResult | None = None) -> None:
        self.result = result
        self.questions = []
        self.has_started, self.may_finish = threading.Event(), threading.Event()

    def check(self, question):
        self.questions.append(question)
        self.has_started.set()
        assert self.may_finish.wait(5)
        return self.result


class BrokenCheck(MeaningCheck):
    def check(self, question):
        raise LLMError("down", "Ollama is not running.")


def _use(check: MeaningCheck) -> MeaningCheck:
    app.dependency_overrides[get_meaning_check] = lambda: check
    return check


@pytest.fixture
def showing(opened):
    """A conversation whose goal can be answered."""
    opened.goal()
    return opened


@pytest.fixture
def joined(showing):
    """A conversation whose goal was met and that waits for the reply."""
    showing.attempt(SAID)
    return showing


@pytest.fixture
def requests():
    with ThreadPoolExecutor(max_workers=2) as pool:
        yield pool


# --- attempts ------------------------------------------------------------------------------


def test_an_accepted_attempt_joins_and_waits_for_its_reply(showing):
    state = showing.attempt(SAID)

    message_id = state["latest_learner_message_id"]
    assert (state["next_step"], state["attempt"], state["goal"]) == ("reply", None, None)
    assert state["joined"] == {
        "message_id": message_id,
        "content": SAID,
        "withdrawn_message_ids": [],
    }
    assert state["outcomes"] == {str(message_id): "met"}
    assert showing.state()["joined"] is None
    assert showing.contents() == ["Buenos días", SAID]


def test_the_check_gets_the_goal_and_what_was_said(showing):
    check = _use(WaitingCheck())
    check.may_finish.set()

    showing.attempt(SAID)

    [question] = check.questions
    assert question.goal.text.startswith("Say that you want two tickets")
    assert (question.said, question.languages.target_name) == (SAID, "Spanish")


def test_an_attempt_is_no_message_while_it_is_checked(showing, requests):
    check = _use(WaitingCheck())
    sent = requests.submit(showing.attempt, SAID)
    assert check.has_started.wait(5)

    state = showing.state()

    assert (state["next_step"], state["attempt"]["content"]) == ("check", SAID)
    assert showing.contents() == ["Buenos días"]
    check.may_finish.set()
    assert sent.result(5)["next_step"] == "reply"


def test_a_failed_check_keeps_the_attempt_and_continue_joins_it(showing):
    _use(BrokenCheck())

    state = showing.attempt(SAID)

    assert (state["next_step"], state["attempt"]["state"]) == ("decide", "failed")
    assert state["attempt"]["feedback"].endswith("Ollama is not running.")
    continued = showing.guided("attempts/first/continue").json()
    assert (continued["next_step"], continued["joined"]["content"]) == ("reply", SAID)
    assert list(continued["outcomes"].values()) == ["continued"]


def test_continue_while_checking_changes_nothing(showing, requests):
    check = _use(WaitingCheck())
    sent = requests.submit(showing.attempt, SAID)
    assert check.has_started.wait(5)

    state = showing.guided("attempts/first/continue").json()

    assert (state["next_step"], state["joined"]) == ("check", None)
    check.may_finish.set()
    sent.result(5)


def test_try_again_removes_the_attempt_and_starts_a_round(showing):
    check = _use(WaitingCheck(CheckResult(AttemptState.MISSED, (0,))))
    check.may_finish.set()
    before = showing.attempt(SAID)

    state = showing.guided("attempts/first", method="DELETE").json()

    assert before["next_step"] == "decide"
    assert (state["next_step"], state["attempt"]) == ("answer", None)
    assert state["round"] == before["round"] + 1


@pytest.mark.parametrize("overtaken_by", ["cancel", "resume"])
def test_a_send_that_arrives_late_is_not_stored(showing, overtaken_by):
    late = showing.attempt_body(SAID)
    if overtaken_by == "cancel":
        showing.guided("attempts/first", method="DELETE")
    else:
        showing.guided("resume")

    assert showing.guided_refusal("attempts", late) == (409, CHANGED)
    assert showing.state()["attempt"] is None


@pytest.mark.parametrize("ended_by", ["cancel", "end"])
def test_an_accepted_attempt_never_joins_after_cancel_or_end_chat(showing, requests, ended_by):
    check = _use(WaitingCheck())
    sent = requests.submit(showing.attempt, SAID)
    assert check.has_started.wait(5)
    if ended_by == "cancel":
        showing.guided("attempts/first", method="DELETE")
    else:
        showing.end()
    check.may_finish.set()

    state = sent.result(5)

    assert (state["joined"], state["attempt"]) == (None, None)
    assert state["next_step"] == ("answer" if ended_by == "cancel" else "none")
    assert showing.contents() == ["Buenos días"]


def test_an_attempt_needs_a_goal(opened):
    assert opened.guided_refusal("attempts", opened.attempt_body()) == (409, NO_GOAL)


def test_an_attempt_waits_for_a_reply_that_is_arriving(showing):
    with get_turn_locks().try_acquire(showing.id):
        assert showing.guided_refusal("attempts", showing.attempt_body()) == (409, BUSY)


@pytest.mark.parametrize(
    "changes",
    [
        {"content": ""},
        {"content": "  \n"},
        {"input_source": "telepathy"},
        {"attempt_id": ""},
        {"attempt_id": "x" * 37},
        {"round": None},
    ],
)
def test_a_malformed_attempt_is_a_422(showing, changes):
    assert showing.guided("attempts", showing.attempt_body(**changes)).status_code == 422
    assert showing.state()["attempt"] is None


def test_a_spoken_attempt_keeps_how_well_it_was_heard(showing):
    showing.attempt(SAID, input_source="voice", transcription_confidence=0.2)

    message = showing.conversations.get_messages(showing.id)[-1]
    assert (message.input_source, message.is_low_confidence) == ("voice", True)


@pytest.mark.parametrize(
    ("method", "action"),
    [
        ("POST", "attempts"),
        ("POST", "attempts/first/continue"),
        ("DELETE", "attempts/first"),
    ],
)
def test_an_ended_or_ordinary_chat_takes_no_attempts(showing, method, action):
    body = showing.attempt_body() if action == "attempts" else None
    showing.end()
    ended = showing.guided(action, body, method)
    showing.id = showing.start(is_guided=False)
    ordinary = showing.guided(action, body, method)

    assert (ended.status_code, ended.json()["detail"]) == (409, ENDED)
    assert ordinary.status_code == 404


# --- the reply -----------------------------------------------------------------------------


def test_the_partner_answers_what_was_said_and_never_sees_the_goal(joined):
    frames = joined.chat("reply")

    assert frames[-1]["message_id"] == joined.state()["last_message_id"]
    assert joined.contents() == ["Buenos días", SAID, "Buenos días"]
    assert joined.state()["next_step"] == "goal"
    assert SAID in joined.told_to_partner()
    assert "two tickets" not in joined.told_to_partner()


def test_a_failed_reply_keeps_the_message_and_can_be_retried(joined):
    joined.partner.mid_reply_errors = [LLMError("gone", "The model stopped.", can_retry=False)]

    assert joined.chat("reply")[-1] == {"error": "The model stopped."}
    assert (joined.state()["next_step"], joined.contents()[1:]) == ("reply", [SAID])
    assert joined.chat("reply")[-1]["done"] is True


@pytest.fixture
def slow_opening(opened, requests):
    """A second tab's opening, still on its way; calling it lets it finish."""
    gate = opened.partner.gate()
    started = len(opened.partner.log)
    asked = requests.submit(opened.chat, "open")
    wait_until(lambda: len(opened.partner.log) > started)

    def finish() -> dict:
        gate.set()
        return asked.result(5)[-1]

    return finish


def test_a_second_opening_that_comes_after_the_learner_is_superseded(opened, slow_opening):
    opened.goal()
    opened.attempt(SAID)

    assert slow_opening() == SUPERSEDED
    assert opened.contents() == ["Buenos días", SAID]
    assert opened.chat("reply")[-1]["done"] is True


def test_an_opening_that_comes_after_end_chat_is_superseded(opened, slow_opening):
    opened.end()

    assert slow_opening() == SUPERSEDED
    assert opened.contents() == ["Buenos días"]


def test_an_ended_chat_is_not_opened_and_the_partner_is_not_asked(practice):
    practice.end()

    assert practice.chat_refusal("open") == (409, ENDED)
    assert practice.partner.log == []


def test_an_ended_roleplay_can_still_be_opened_as_before(practice):
    practice.id = practice.start(is_guided=False)
    practice.end()

    assert practice.chat("open")[-1]["message_id"] is not None


def test_a_second_opening_before_the_learner_speaks_is_kept(opened, slow_opening):
    assert slow_opening()["message_id"] is not None
    assert len(opened.contents()) == 2


def test_a_late_opening_of_a_roleplay_is_stored_as_before(practice, requests):
    practice.id = practice.start(is_guided=False)
    gate = practice.partner.gate()
    asked = requests.submit(practice.chat, "open")
    wait_until(lambda: practice.partner.log)
    practice.end()
    gate.set()

    assert asked.result(5)[-1]["message_id"] is not None
    assert practice.contents() == ["Buenos días"]


def test_a_reply_that_comes_too_late_is_superseded(joined, requests):
    gate = joined.partner.gate()
    started = len(joined.partner.log)
    asked = requests.submit(joined.chat, "reply")
    wait_until(lambda: len(joined.partner.log) > started)
    joined.conversations.save_message(joined.id, "user", "Otra cosa.")
    gate.set()

    assert asked.result(5)[-1] == SUPERSEDED
    assert joined.contents()[1:] == [SAID, "Otra cosa."]


def test_two_replies_at_once_make_one_reply_and_one_409(joined, requests):
    gate = joined.partner.gate()
    asked = requests.submit(joined.chat, "reply")
    wait_until(lambda: get_turn_locks().is_held(joined.id))

    refused = joined.chat_refusal("reply")
    gate.set()

    assert refused == (409, BUSY)
    assert asked.result(5)[-1]["done"] is True


def test_there_is_nothing_to_reply_to_before_the_learner_speaks(practice):
    assert practice.chat_refusal("reply") == (409, NO_MESSAGE)
    practice.chat("open")
    assert practice.chat_refusal("reply") == (409, NO_MESSAGE)
    assert not get_turn_locks().is_held(practice.id)


def test_an_ended_chat_gets_no_reply(joined):
    joined.end()

    assert joined.chat_refusal("reply") == (409, ENDED)


def test_a_roleplay_has_no_reply_route(joined):
    joined.id = joined.start(is_guided=False)

    assert joined.chat_refusal("reply") == (409, "This is not a guided conversation.")


def test_an_unknown_chat_has_no_reply(joined):
    joined.id = 999

    assert joined.chat_refusal("reply") == (404, "Conversation not found")


@pytest.mark.parametrize("leave_at_frame", [BEFORE_ANY_FRAME, 1])
async def test_a_client_that_leaves_during_a_reply_frees_the_chat(joined, leave_at_frame):
    await post_and_leave(app, f"/api/chat/{joined.id}/reply", {}, leave_at_frame, "2.4")

    assert not get_turn_locks().is_held(joined.id)


# --- live delivery -------------------------------------------------------------------------


class HeldBackTokens:
    """The first token at once, and the rest only when the test says so."""

    def __init__(self) -> None:
        self.may_finish = threading.Event()

    def __iter__(self):
        yield "Buenos"
        assert self.may_finish.wait(5)
        yield " días"


@pytest.mark.parametrize("action", ["open", "reply"])
async def test_the_first_token_does_not_wait_for_the_rest(practice, action):
    if action == "reply":
        await asyncio.to_thread(_until_joined, practice)
    tokens = practice.partner.tokens = HeldBackTokens()
    client = LeavingClient(leave_at_frame=99, spec_version="2.4")

    request = asyncio.create_task(client.post(app, f"/api/chat/{practice.id}/{action}", {}))
    try:
        await asyncio.wait_for(_first_frame(client), timeout=3)
        first = list(client.frames)
    finally:
        tokens.may_finish.set()
        await request

    assert first == [{"token": "Buenos"}]
    assert client.frames[-1]["done"] is True


def _until_joined(practice) -> None:
    practice.chat("open")
    practice.goal()
    practice.attempt()


async def _first_frame(client: LeavingClient) -> None:
    while not client.frames:
        await asyncio.sleep(0.01)


# --- what guided practice leaves out -------------------------------------------------------


def test_an_ordinary_message_is_refused(showing):
    body = {"content": SAID, "input_source": "keyboard"}

    refusal = showing.chat_refusal("message", body)

    assert refusal == (409, "Guided practice takes attempts, not messages.")
    assert showing.contents() == ["Buenos días"]
    assert not get_turn_locks().is_held(showing.id)


def test_strict_corrections_add_nothing(showing):
    showing.set(correction_mode="strict")
    calls = len(showing.goals.prompts)

    showing.attempt("Yo querer dos billete.")
    frames = showing.chat("reply")

    assert [next(iter(frame)) for frame in frames] == ["token", "token", "done"]
    assert len(showing.goals.prompts) == calls
    notes = showing.client.get(f"/api/corrections/conversations/{showing.id}").json()
    assert notes["feedback"] == []


def test_goals_and_unjoined_attempts_stay_out_of_the_summary(joined):
    from app.services.factory import get_structured_llm

    joined.chat("reply")
    joined.goal()
    _use(BrokenCheck())
    joined.attempt("Un taxi.", attempt_id="second")
    summary = ScriptedSummaryLLM()
    app.dependency_overrides[get_structured_llm] = lambda: summary

    assert joined.client.get(f"/api/conversations/{joined.id}/summary").status_code == 200

    assert SAID in summary.last_prompt
    for unsaid in ("two tickets", "platform", "Un taxi."):
        assert unsaid not in summary.last_prompt
