"""012 T006: every kind of speech is kept beside the configured database (research R4).

Message ids start at 1 in each database, so a run on a scratch database must never write into the
learner's own speech folder.
"""

from pathlib import Path

import pytest

from app.config import get_settings
from app.main import app
from app.podcasts.host_routes import get_sample_cache_dir
from app.services.factory import close_spoken_parts, get_spoken_parts
from tests.integration.conversation_levels.level_harness import wait_until
from tests.support.guided_harness import guided_harness
from tests.support.podcast_harness import PodcastHarness, podcast_harness, post_stream
from tests.support.scripted_goal_llm import TICKET_HINTS

VOICE = "es_ES-davefx-medium"


@pytest.fixture(autouse=True)
def isolated_tts_cache():
    """Stands in for the shared fixture: these tests are about the real setting."""


@pytest.fixture
def speech_folder(tmp_path, monkeypatch) -> Path:
    """Where speech belongs while a scratch database is configured."""
    scratch = tmp_path / "scratch"
    monkeypatch.setattr(get_settings(), "db_path", scratch / "app.db")
    return scratch / "tts_cache"


@pytest.fixture
def harness(tmp_path, speech_folder):
    """The podcast harness, with the app's own choice of folder for samples and parts."""
    close_spoken_parts()
    with podcast_harness(tmp_path) as podcast:
        del app.dependency_overrides[get_sample_cache_dir]
        del app.dependency_overrides[get_spoken_parts]
        yield podcast


def _spoken_paths(harness: PodcastHarness) -> list[Path]:
    return [path for _voice, _text, path in harness.speech.synthesized]


def _roleplay(harness: PodcastHarness) -> int:
    body = {"scenario_id": "order-at-restaurant"}
    return harness.client.post("/api/conversations", json=body).json()["id"]


def test_background_speech_is_kept_beside_the_database(harness, speech_folder):
    conversation_id = _roleplay(harness)

    body = {"content": "Hola", "input_source": "keyboard"}
    frames = post_stream(harness.client, f"/api/chat/{conversation_id}/message", body)

    message_id = frames[-1]["message_id"]
    wait_until(lambda: harness.conversations.get_message(message_id).tts_audio_path is not None)
    assert _spoken_paths(harness) == [speech_folder / f"{message_id}.wav"]


def test_a_message_spoken_on_request_is_kept_beside_the_database(harness, speech_folder):
    message = harness.conversations.save_message(_roleplay(harness), "assistant", "Hola")

    response = harness.client.get(f"/api/audio/tts/{message.id}")

    assert response.status_code == 200
    assert _spoken_paths(harness) == [speech_folder / f"{message.id}.wav"]


def test_a_flashcard_word_is_kept_beside_the_database(harness, speech_folder):
    word = harness.conversations.save_vocabulary_item("queso", "cheese", "es", "en")

    response = harness.client.get(f"/api/flashcards/tts/{word.id}")

    assert response.status_code == 200
    assert _spoken_paths(harness) == [speech_folder / f"vocab_{word.id}.wav"]


def test_a_voice_sample_is_kept_beside_the_database(harness, speech_folder):
    query = {"voice_key": VOICE, "name": "Lucía"}

    response = harness.client.get("/api/podcasts/voice-sample", params=query)

    assert response.status_code == 200
    assert [path.parent for path in _spoken_paths(harness)] == [speech_folder / "voice_samples"]


def test_episode_parts_are_kept_beside_the_database(harness, speech_folder):
    episode_id = harness.start("panel")

    frames = harness.stream(episode_id, "next")

    [part] = [frame for frame in frames if frame.get("event") == "line_part"]
    assert harness.client.get(part["audio_url"]).status_code == 200
    assert [path.parent for path in _spoken_paths(harness)] == [speech_folder / "parts"]


def test_a_hints_phrase_is_kept_beside_the_database(tmp_path, speech_folder):
    with guided_harness(tmp_path) as practice:
        practice.chat("open")
        goal_id = practice.goal()["goal"]["id"]
        practice.goals.answers = [TICKET_HINTS]
        practice.guided(f"goals/{goal_id}/hints", {"opened": 3})

        response = practice.guided(f"goals/{goal_id}/speech", method="GET")

    assert response.status_code == 200
    assert len(list((speech_folder / "phrases").glob("*.wav"))) == 1


def test_speech_stored_under_another_folder_still_plays(harness, speech_folder, tmp_path):
    conversations = harness.conversations
    message = conversations.save_message(_roleplay(harness), "assistant", "Hola")
    earlier = tmp_path / "earlier" / "1.wav"
    earlier.parent.mkdir()
    earlier.write_bytes(b"earlier speech")
    conversations.set_tts_path(message.id, str(earlier))

    response = harness.client.get(f"/api/audio/tts/{message.id}")

    assert response.content == b"earlier speech"
    assert _spoken_paths(harness) == []
