"""012 T023: reviewed text is what the learner meant to say, however it was heard (FR-008)."""

import pytest

from app.conversation_turns import LearnerMessageRequest, save_learner_message
from app.services.storage.sqlite import SQLiteStorageProvider
from tests.support.scratch_database import make_session

MISHEARD = 0.31


@pytest.fixture
def storage(tmp_path):
    session = make_session(tmp_path / "learner.db")
    yield SQLiteStorageProvider(session)
    session.close()


def _saved(storage, **body):
    conversation = storage.create_conversation("s", "S", "es", "en", "llama3.1")
    request = LearnerMessageRequest(content="Quiero dos billetes", **body)
    return save_learner_message(storage, conversation.id, request)


def test_reviewed_speech_is_stored_as_trusted(storage):
    message = _saved(
        storage, input_source="voice", transcription_confidence=MISHEARD, is_reviewed=True
    )

    assert message.is_low_confidence is False


def test_reviewed_speech_keeps_its_confidence(storage):
    message = _saved(
        storage, input_source="voice", transcription_confidence=MISHEARD, is_reviewed=True
    )

    assert message.transcription_confidence == MISHEARD


@pytest.mark.parametrize(("confidence", "is_low"), [(MISHEARD, True), (0.0, True), (0.95, False)])
def test_speech_sent_without_review_keeps_its_own_rule(storage, confidence, is_low):
    message = _saved(storage, input_source="voice", transcription_confidence=confidence)

    assert message.is_low_confidence is is_low


def test_reviewed_typing_carries_no_confidence_information(storage):
    message = _saved(storage, input_source="keyboard", is_reviewed=True)

    assert (message.transcription_confidence, message.is_low_confidence) == (None, None)
