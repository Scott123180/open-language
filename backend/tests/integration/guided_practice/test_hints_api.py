"""012 T106: opening hints and hearing the phrase (contracts/api.md §4, FR-046 to FR-051)."""

import json
import threading
from concurrent.futures import ThreadPoolExecutor

import pytest

from app.config import get_settings
from app.guided_practice.services.meaning_check import MeaningCheck
from app.main import app
from app.services.factory import get_meaning_check
from app.services.llm.base import LLMError
from app.services.tts.base import TTSProvider
from tests.support.fake_speech import override_speech
from tests.support.scripted_goal_llm import (
    ONE_WORD_HINTS,
    PLATFORM,
    TICKET_HINTS,
    TICKET_PHRASE,
    hint_answer,
)
from tests.support.watched_once_per_key import watch_waiting

WORDS = json.loads(TICKET_HINTS)["words"]
CLOSED = {"words": [], "start": None, "phrase": None}
NOT_OPEN = (409, "Open the full phrase first.")
ENDED = (409, "This conversation has ended.")


@pytest.fixture
def showing(opened):
    """A conversation whose goal can be answered, and a model that will make its hints next."""
    opened.goal()
    opened.goals.answers = [TICKET_HINTS]
    return opened


@pytest.fixture
def requests():
    with ThreadPoolExecutor(max_workers=2) as pool:
        yield pool


def _open(practice, opened: int, goal_id: int | None = None):
    goal_id = goal_id or practice.state()["goal"]["id"]
    return practice.guided(f"goals/{goal_id}/hints", {"opened": opened})


def _speech(practice, goal_id: int | None = None):
    goal_id = goal_id or practice.state()["goal"]["id"]
    return practice.guided(f"goals/{goal_id}/speech", method="GET")


def _refused(response) -> tuple[int, str]:
    return response.status_code, response.json()["detail"]


def _model_calls(practice) -> int:
    """Without the call that wrote the goal."""
    return len(practice.goals.prompts) - 1


def test_each_press_opens_one_more_hint_and_the_model_works_once(showing):
    assert showing.state()["goal"]["hints"] == CLOSED

    seen = [_open(showing, opened).json()["goal"] for opened in (1, 2, 3)]

    start = "Quiero dos billetes…"
    assert [goal["hints_opened"] for goal in seen] == [1, 2, 3]
    assert [goal["hints"] for goal in seen] == [
        {"words": WORDS, "start": None, "phrase": None},
        {"words": WORDS, "start": start, "phrase": None},
        {"words": WORDS, "start": start, "phrase": TICKET_PHRASE},
    ]
    assert _model_calls(showing) == 1


def test_repeating_a_press_closes_nothing(showing):
    _open(showing, 3)

    assert _open(showing, 1).json()["goal"]["hints_opened"] == 3


def test_two_presses_at_once_make_one_model_call(showing, requests):
    someone_waits = watch_waiting(app)
    gate = showing.goals.gate()
    showing.goals.has_started.clear()
    first = requests.submit(_open, showing, 1)
    assert showing.goals.has_started.wait(5)
    second = requests.submit(_open, showing, 2)
    has_waited = someone_waits.wait(2)
    gate.set()

    assert has_waited
    assert {first.result(5).status_code, second.result(5).status_code} == {200}
    assert showing.state()["goal"]["hints_opened"] == 2
    assert _model_calls(showing) == 1


def test_hints_survive_reopening(showing):
    _open(showing, 2)

    goal = showing.guided("resume").json()["goal"]

    assert (goal["hints_opened"], goal["hints"]["words"]) == (2, WORDS)


def test_hints_use_the_level_stored_with_the_goal(opened):
    opened.set(conversation_level="beginner")
    opened.goal()
    opened.set(conversation_level="natural")
    opened.goals.answers = [TICKET_HINTS]

    _open(opened, 1)

    assert "at most 8 words per sentence" in opened.goals.prompts[-1]
    assert "Buenos días" in opened.goals.prompts[-1]


class WaitingCheck(MeaningCheck):
    def __init__(self) -> None:
        self.has_started, self.may_finish = threading.Event(), threading.Event()

    def check(self, question):
        self.has_started.set()
        assert self.may_finish.wait(5)


def test_hints_open_while_an_attempt_is_checked(showing, requests):
    check = WaitingCheck()
    app.dependency_overrides[get_meaning_check] = lambda: check
    sent = requests.submit(showing.attempt)
    assert check.has_started.wait(5)

    state = _open(showing, 1).json()

    assert (state["next_step"], state["goal"]["hints"]["words"]) == ("check", WORDS)
    check.may_finish.set()
    assert sent.result(5)["next_step"] == "reply"


def test_the_answered_goal_can_open_more_hints(showing):
    goal_id = showing.state()["goal"]["id"]
    _open(showing, 1)
    showing.attempt()

    state = _open(showing, 2, goal_id).json()

    assert (state["goal"], state["answered_goal"]["hints_opened"]) == (None, 2)
    assert _model_calls(showing) == 1


def test_an_earlier_goal_of_the_chat_is_left_alone(showing):
    earlier = showing.state()["goal"]["id"]
    for goal in (PLATFORM, None):
        showing.attempt()
        showing.chat("reply")
        if goal:
            showing.goals.answers = [goal]
            showing.goal()
    before = showing.state()
    calls = _model_calls(showing)

    response = _open(showing, 1, earlier)

    assert (response.status_code, response.json()) == (200, before)
    assert _model_calls(showing) == calls


def test_a_goal_of_another_chat_is_not_found(showing):
    goal_id = showing.state()["goal"]["id"]
    showing.id = showing.start()

    assert _refused(_open(showing, 1, goal_id)) == (404, "Goal not found")
    assert _refused(_speech(showing, goal_id)) == (404, "Goal not found")


@pytest.mark.parametrize("hint", [0, 4, None])
def test_there_are_three_hints(showing, hint):
    assert _open(showing, hint).status_code == 422


def test_an_ended_chat_opens_and_speaks_nothing(showing):
    goal_id = showing.state()["goal"]["id"]
    _open(showing, 3)
    showing.end()

    assert _refused(_open(showing, 3, goal_id)) == ENDED
    assert _refused(_speech(showing, goal_id)) == ENDED


def test_a_provider_failure_keeps_the_goal_and_can_be_retried(showing):
    showing.goals.answers = [LLMError("down", "Ollama is not running."), TICKET_HINTS]
    before = showing.state()

    assert _refused(_open(showing, 1)) == (503, "Ollama is not running.")
    assert showing.state() == before
    assert _open(showing, 1).json()["goal"]["hints_opened"] == 1


def test_unusable_hints_are_a_502_and_keep_the_goal(showing):
    showing.goals.answers = [ONE_WORD_HINTS, ONE_WORD_HINTS]

    assert _refused(_open(showing, 1)) == (502, "The answer could not be used.")
    assert showing.state()["goal"]["hints_opened"] == 0


# --- hearing the phrase --------------------------------------------------------------------


@pytest.mark.parametrize("hint", [0, 1, 2])
def test_the_phrase_is_not_spoken_before_the_third_hint(showing, hint):
    if hint:
        _open(showing, hint)

    assert _refused(_speech(showing)) == NOT_OPEN


def test_the_phrase_is_spoken_in_the_practice_language_once(showing):
    speech = override_speech(app)
    _open(showing, 3)

    first, second = _speech(showing), _speech(showing)

    assert (first.status_code, first.headers["content-type"]) == (200, "audio/wav")
    assert first.content == second.content
    [(voice, text, path)] = speech.synthesized
    assert (voice[:2], text) == ("es", TICKET_PHRASE)
    assert get_settings().tts_cache_dir in path.parents


def _spoken_files() -> set[str]:
    return {path.name for path in get_settings().tts_cache_dir.glob("phrases/*")}


def test_the_audio_is_named_by_voice_and_phrase(showing):
    override_speech(app)
    _open(showing, 3)
    _speech(showing)
    one = _spoken_files()
    showing.set(target_language="es", tts_voice="es_AR-daniela-high")
    _speech(showing)
    two = _spoken_files()
    showing.attempt()
    showing.chat("reply")
    showing.goals.answers = [
        PLATFORM,
        hint_answer("¿De qué andén sale?", ("qué andén", "which platform"), ("sale", "leaves")),
    ]
    showing.goal()
    _open(showing, 3)
    _speech(showing)

    assert [len(one), len(two), len(_spoken_files())] == [1, 2, 3]


def test_a_missing_voice_is_a_503_and_practice_goes_on(showing):
    override_speech(app, installed=set())
    _open(showing, 3)

    response = _speech(showing)

    assert response.status_code == 503
    assert "Spanish" in response.json()["detail"]
    assert showing.attempt()["next_step"] == "reply"


def test_speech_that_fails_half_way_leaves_nothing_to_play(showing, monkeypatch):
    class HalfSpoken(TTSProvider):
        voice_name = "half"

        def synthesize(self, text, output_path):
            output_path.write_bytes(b"RIFF")
            raise RuntimeError("the disk is full")

    speech = override_speech(app)
    _open(showing, 3)
    with monkeypatch.context() as broken:
        broken.setattr(type(speech), "__call__", lambda *_args: HalfSpoken())
        with pytest.raises(RuntimeError):
            _speech(showing)

    assert _spoken_files() == set()
    assert _speech(showing).content.startswith(b"RIFF")
