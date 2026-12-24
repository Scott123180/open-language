"""012 T024: reviewed text is trusted in an episode as it is in a role-play (FR-008, FR-011)."""

import pytest
from fastapi import Depends

from app.corrections.services.evaluator import CorrectionEvaluator, CorrectionFinding
from app.corrections.services.pause_tracker import CorrectionPauseTracker
from app.corrections.services.sqlite_storage import SQLiteCorrectionStorageProvider
from app.corrections.services.strategies import GentleCorrectionStrategy, StrictCorrectionStrategy
from app.main import app
from app.services.factory import get_correction_storage, get_correction_strategy

SAID = "Yo tener veinte años"
MISHEARD = {"input_source": "voice", "transcription_confidence": 0.31}
FINDING = CorrectionFinding(
    category="conjugation",
    error_fragment="Yo tener",
    corrected_text="Yo tengo veinte años",
    explanation="Tener must be conjugated as tengo with yo.",
    rank=0,
)


class OneFindingEvaluator(CorrectionEvaluator):
    def evaluate(self, request):
        return (FINDING,)


def _strict(correction_storage=Depends(get_correction_storage)):
    return StrictCorrectionStrategy(
        OneFindingEvaluator(), CorrectionPauseTracker(correction_storage)
    )


def _gentle():
    return GentleCorrectionStrategy(OneFindingEvaluator())


@pytest.fixture
def note_kinds_after(podcast_client):
    """Say one misheard line in a new episode; return the kinds of the notes stored for it."""

    def say(strategy, is_reviewed: bool) -> list[str]:
        app.dependency_overrides[get_correction_strategy] = strategy
        episode_id = podcast_client.legacy_episode("one_host")
        podcast_client.stream(episode_id, "next")
        podcast_client.say(episode_id, SAID, is_reviewed=is_reviewed, **MISHEARD)
        corrections = SQLiteCorrectionStorageProvider(podcast_client.session())
        return [note.kind for note in corrections.list_feedback(episode_id)]

    return say


@pytest.mark.parametrize("strategy", [_strict, _gentle])
def test_reviewed_speech_is_corrected(note_kinds_after, strategy):
    assert note_kinds_after(strategy, is_reviewed=True) == ["correction"]


@pytest.mark.parametrize(("strategy", "kinds"), [(_strict, ["repeat_request"]), (_gentle, [])])
def test_unreviewed_speech_keeps_its_own_rule(note_kinds_after, strategy, kinds):
    assert note_kinds_after(strategy, is_reviewed=False) == kinds
