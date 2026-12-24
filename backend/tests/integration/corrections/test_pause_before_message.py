"""012 T045: each learner message keeps the pause as it was just before it (FR-027)."""

import pytest

from app.corrections.services.evaluator import CorrectionFinding
from app.corrections.services.storage import PauseCounters
from tests.integration.corrections.conftest import build_gentle_harness, build_strict_harness

FINDING = CorrectionFinding(
    category="conjugation",
    error_fragment="Yo tener",
    corrected_text="Yo tengo veinte años",
    explanation="Tener must be conjugated as tengo with yo.",
    rank=0,
)
NO_PAUSE = PauseCounters(0, awaiting_clarification=False)


def _message_id(events: list[dict]) -> int:
    return events[0]["message_id"]


def test_strict_saves_the_tries_counted_before_each_message(make_harness):
    harness = build_strict_harness(make_harness, (FINDING,))
    conversation_id = harness.create_conversation()

    sent = [_message_id(harness.send(conversation_id, "Yo tener")) for _try in range(3)]

    saved = [harness.correction_storage.get_pause_before(message_id) for message_id in sent]
    assert [state.consecutive_corrected_attempts for state in saved] == [0, 1, 2]


def test_strict_saves_that_a_repeat_was_awaited(make_harness):
    harness = build_strict_harness(make_harness, ())
    conversation_id = harness.create_conversation()
    unclear = {"input_source": "voice", "transcription_confidence": 0.1}
    harness.send(conversation_id, "mumble", **unclear)

    message_id = _message_id(harness.send(conversation_id, "Hola"))

    saved = harness.correction_storage.get_pause_before(message_id)
    assert saved == PauseCounters(0, awaiting_clarification=True)


@pytest.mark.parametrize("mode", ["off", "gentle"])
def test_the_pause_is_saved_in_the_other_modes_too(make_harness, mode):
    """So that a mode change between two messages is safe (data-model §3)."""
    harness = make_harness(mode="off") if mode == "off" else build_gentle_harness(make_harness, ())
    message_id = _message_id(harness.send(harness.create_conversation(), "Hola"))

    assert harness.correction_storage.get_pause_before(message_id) == NO_PAUSE
