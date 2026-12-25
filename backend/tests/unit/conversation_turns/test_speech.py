"""012 T046: a withdrawn message leaves no speech behind (FR-019, FR-028; research R4)."""

import asyncio
from contextlib import contextmanager
from dataclasses import dataclass, field

import pytest
from sqlalchemy.orm import sessionmaker

from app.config import get_settings
from app.conversation_turns import (
    discard_speech,
    discard_withdrawn_speech,
    keep_speech,
    schedule_speech,
)
from app.services.storage.base import LearnerMessageDraft
from app.services.storage.sqlite import SQLiteStorageProvider
from app.services.tts.base import TTSProvider
from tests.support.fake_speech import write_silent_wav
from tests.support.scratch_database import make_sessions


@pytest.fixture
def speech_folder(tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "db_path", tmp_path / "app.db")
    folder = get_settings().tts_cache_dir
    folder.mkdir()
    return folder


@pytest.fixture
def sessions(tmp_path):
    return make_sessions(tmp_path / "app.db")


@pytest.fixture
def storage(sessions):
    with sessions() as session:
        yield SQLiteStorageProvider(session)


@pytest.fixture
def exchange(storage) -> tuple[int, int, int]:
    """(conversation, learner message, reply)."""
    conversation = storage.create_conversation("s", "S", "es", "en", "llama3.1")
    said = storage.save_message(conversation.id, "user", "Hola")
    reply = storage.save_message(conversation.id, "assistant", "¡Buenos días!")
    return conversation.id, said.id, reply.id


class SilentSpeech(TTSProvider):
    """Writes a silent WAV, after whatever else happens while the line is being spoken."""

    def __init__(self, meanwhile=lambda: None) -> None:
        self._meanwhile = meanwhile

    @property
    def voice_name(self) -> str:
        return "silent"

    def synthesize(self, text, output_path) -> None:
        self._meanwhile()
        write_silent_wav(output_path)


def _redo(sessions, exchange) -> None:
    """Withdraw the exchange as another request would, in a session of its own."""
    conversation_id, said_id, _reply_id = exchange
    draft = LearnerMessageDraft("Buenas", "keyboard", None, None)
    with sessions() as session:
        SQLiteStorageProvider(session).replace_latest_exchange(conversation_id, said_id, draft)


@dataclass
class BackgroundStorage:
    """Storage for the worker. Remembers what was opened, and whether it was closed."""

    sessions: sessionmaker
    storage_class: type[SQLiteStorageProvider] = SQLiteStorageProvider
    steps: list[str] = field(default_factory=list)

    @contextmanager
    def __call__(self):
        self.steps.append("opened")
        try:
            with self.sessions() as session:
                yield self.storage_class(session)
        finally:
            self.steps.append("closed")


@pytest.fixture
def background(sessions) -> BackgroundStorage:
    return BackgroundStorage(sessions)


async def _speak_in_the_background(open_storage, tts, message_id: int) -> None:
    loop = asyncio.get_running_loop()
    await schedule_speech(loop, open_storage, tts, message_id, "¡Buenos días!")


async def test_background_speech_is_kept_with_its_message(
    storage, background, exchange, speech_folder
):
    reply_id = exchange[-1]

    await _speak_in_the_background(background, SilentSpeech(), reply_id)

    audio_path = speech_folder / f"{reply_id}.wav"
    assert audio_path.exists()
    assert storage.get_message(reply_id).tts_audio_path == str(audio_path)


async def test_background_speech_that_ends_after_a_redo_leaves_no_file(
    background, sessions, exchange, speech_folder
):
    tts = SilentSpeech(meanwhile=lambda: _redo(sessions, exchange))

    await _speak_in_the_background(background, tts, exchange[-1])

    assert list(speech_folder.iterdir()) == []


async def test_the_worker_opens_its_storage_after_the_speech_and_closes_it(
    background, exchange, speech_folder
):
    tts = SilentSpeech(meanwhile=lambda: background.steps.append("spoken"))

    await _speak_in_the_background(background, tts, exchange[-1])

    assert background.steps == ["spoken", "opened", "closed"]


class FullDisk(SQLiteStorageProvider):
    def set_tts_path(self, message_id, audio_path):
        raise RuntimeError("the disk is full")


async def test_the_worker_closes_its_storage_when_the_write_fails(
    background, exchange, speech_folder
):
    background.storage_class = FullDisk

    with pytest.raises(RuntimeError):
        await _speak_in_the_background(background, SilentSpeech(), exchange[-1])

    assert background.steps == ["opened", "closed"]


def test_keep_speech_says_that_it_was_kept(storage, exchange, speech_folder):
    audio_path = speech_folder / "reply.wav"
    write_silent_wav(audio_path)

    assert keep_speech(storage, exchange[-1], audio_path) is True
    assert audio_path.exists()


def test_keep_speech_deletes_the_speech_of_a_missing_message(storage, speech_folder):
    audio_path = speech_folder / "9999.wav"
    write_silent_wav(audio_path)

    assert keep_speech(storage, 9999, audio_path) is False
    assert not audio_path.exists()


def test_discard_speech_deletes_only_that_messages_file(speech_folder):
    for name in ("7.wav", "77.wav", "vocab_7.wav"):
        write_silent_wav(speech_folder / name)

    discard_speech(7)

    assert sorted(path.name for path in speech_folder.iterdir()) == ["77.wav", "vocab_7.wav"]


def test_discard_speech_never_deletes_the_path_stored_in_the_row(
    storage, exchange, speech_folder, tmp_path
):
    """A copied database still names the original's files (research R4)."""
    original = tmp_path / "original" / "reply.wav"
    write_silent_wav(original)
    storage.set_tts_path(exchange[-1], str(original))

    discard_speech(exchange[-1])

    assert original.exists()


def test_discarding_speech_that_was_never_made_is_harmless(speech_folder):
    discard_speech(7)

    assert list(speech_folder.iterdir()) == []


def test_a_file_that_cannot_be_deleted_does_not_keep_the_others(speech_folder, monkeypatch):
    """The exchange has gone by then, so nothing may look like a failed redo."""
    kept, deleted = speech_folder / "7.wav", speech_folder / "8.wav"
    kept.mkdir(parents=True)
    deleted.write_bytes(b"speech")

    discard_withdrawn_speech((7, 8))

    assert kept.exists()
    assert not deleted.exists()
