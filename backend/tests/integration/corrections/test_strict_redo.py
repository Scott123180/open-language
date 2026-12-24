"""012 T053: a redo returns Strict's pause to where it was before the message (FR-027, R15)."""

import pytest
from fastapi import Depends

from app.corrections.models import CorrectionPauseBefore
from app.corrections.services.evaluator import CorrectionEvaluator, CorrectionFinding
from app.corrections.services.pause_tracker import CorrectionPauseTracker
from app.corrections.services.sqlite_storage import SQLiteCorrectionStorageProvider
from app.corrections.services.storage import PauseCounters
from app.corrections.services.strategies import OffCorrectionStrategy, StrictCorrectionStrategy
from app.main import app
from app.services.factory import get_correction_storage, get_correction_strategy
from tests.support.podcast_harness import podcast_harness, post_stream

FINDING = CorrectionFinding(
    category="conjugation",
    error_fragment="Yo tener",
    corrected_text="Yo tengo hambre",
    explanation="Tener must be conjugated as tengo with yo.",
    rank=0,
)
WRONG, RIGHT = "Yo tener hambre", "Yo tengo hambre"
UNCLEAR = {"input_source": "voice", "transcription_confidence": 0.1}


class ErrorSpotter(CorrectionEvaluator):
    """Finds the one mistake these tests make."""

    def evaluate(self, request):
        return (FINDING,) if "tener" in request.learner_text else ()


def _strict(storage=Depends(get_correction_storage)):
    return StrictCorrectionStrategy(ErrorSpotter(), CorrectionPauseTracker(storage))


class StrictChat:
    def __init__(self, harness) -> None:
        self._harness = harness
        body = {"scenario_id": "order-at-restaurant"}
        self.id = harness.client.post("/api/conversations", json=body).json()["id"]

    def say(self, content: str, **body) -> list[dict]:
        payload = {"content": content, "input_source": "keyboard", **body}
        return post_stream(self._harness.client, f"/api/chat/{self.id}/message", payload)

    @property
    def storage(self) -> SQLiteCorrectionStorageProvider:
        return SQLiteCorrectionStorageProvider(self._harness.session())

    def pause(self) -> tuple[int, bool]:
        state = self.storage.get_pause_state(self.id)
        return state.consecutive_corrected_attempts, state.awaiting_clarification


@pytest.fixture
def chat(tmp_path):
    with podcast_harness(tmp_path) as harness:
        app.dependency_overrides[get_correction_strategy] = _strict
        yield StrictChat(harness)


def _id_of(frames: list[dict]) -> int:
    return frames[0]["message_id"]


def _notes(frames: list[dict]) -> list[str]:
    return [note["kind"] for f in frames if f.get("event") == "feedback" for note in f["notes"]]


def test_redoing_the_first_try_counts_it_once(chat):
    first = _id_of(chat.say(WRONG))

    frames = chat.say(WRONG, replaces_message_id=first)

    assert _notes(frames) == ["correction"]
    assert chat.pause() == (1, False)


def test_redoing_the_second_try_leaves_one_try_before_it(chat):
    chat.say(WRONG)
    second = _id_of(chat.say(WRONG))

    frames = chat.say(WRONG, replaces_message_id=second)

    assert _notes(frames) == ["correction"]
    assert chat.pause() == (2, False)


def test_redoing_the_message_that_was_let_through_lets_the_new_one_through(chat):
    chat.say(WRONG)
    chat.say(WRONG)
    released = _id_of(chat.say(WRONG))
    assert chat.pause() == (0, False)

    frames = chat.say(WRONG, replaces_message_id=released)

    assert _notes(frames) == []
    assert frames[-1]["message_id"] is not None


def test_redoing_unclear_speech_may_ask_for_a_repeat_again(chat):
    unclear = _id_of(chat.say("mumble", **UNCLEAR))
    assert chat.pause() == (0, True)

    frames = chat.say("mumble", replaces_message_id=unclear, **UNCLEAR)

    assert _notes(frames) == ["repeat_request"]


def test_redoing_the_repeat_still_counts_as_the_repeat(chat):
    chat.say("mumble", **UNCLEAR)
    repeat = _id_of(chat.say("mumble again", **UNCLEAR))
    assert chat.pause() == (0, False)

    frames = chat.say("mumble once more", replaces_message_id=repeat, **UNCLEAR)

    assert _notes(frames) == []


def test_the_new_message_remembers_the_same_pause(chat):
    chat.say(WRONG)
    second = _id_of(chat.say(WRONG))

    new = _id_of(chat.say(RIGHT, replaces_message_id=second))

    assert chat.storage.get_pause_before(new) == PauseCounters(1, awaiting_clarification=False)


def test_a_message_from_before_the_feature_starts_from_no_tries(chat):
    app.dependency_overrides[get_correction_strategy] = OffCorrectionStrategy
    old = _id_of(chat.say(WRONG))
    storage = chat.storage
    storage._db.query(CorrectionPauseBefore).delete()
    storage.set_pause_state(chat.id, attempts=2, awaiting_clarification=True)

    chat.say(RIGHT, replaces_message_id=old)

    assert chat.pause() == (0, False)
