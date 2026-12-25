"""012 T051: redoing the learner's latest message in role-play (api §3, FR-019 to FR-026)."""

import asyncio
import threading
from dataclasses import dataclass

import pytest

from app.config import get_settings
from app.corrections.services.sqlite_storage import SQLiteCorrectionStorageProvider
from app.corrections.services.storage import FeedbackDraft
from app.main import app
from app.models.learning_tool_result import LearningToolResult
from app.services.conversation import ConversationEngine
from app.services.factory import get_correction_storage, get_storage, get_turn_locks
from app.services.llm.base import LLMError
from app.services.storage.sqlite import SQLiteStorageProvider
from tests.integration.conversation_levels.level_harness import wait_until
from tests.support.engine_overrides import install_session_provider
from tests.support.leaving_client import BEFORE_ANY_FRAME, LeavingClient, post_and_leave
from tests.support.podcast_harness import PodcastHarness, podcast_harness, post_stream
from tests.support.recording_session_provider import RecordingSessionProvider

BUSY = "A reply is still on its way. Wait for it to finish."
NOT_LATEST = "Only your latest message can be redone."
ENDED = "This conversation has ended."
SPEC_VERSIONS = ["2.3", "2.4"]
NOTE = FeedbackDraft("correction", None, "Quiero", "Quisiera", "Politer.", "gentle")


@dataclass
class Chat:
    """One role-play over the real storage, with a scripted model."""

    harness: PodcastHarness
    model: RecordingSessionProvider
    engine: ConversationEngine
    id: int = 0

    def start(self) -> int:
        body = {"scenario_id": "order-at-restaurant"}
        return self.harness.client.post("/api/conversations", json=body).json()["id"]

    @property
    def path(self) -> str:
        return f"/api/chat/{self.id}/message"

    def send(self, content: str, **body) -> list[dict]:
        return post_stream(self.harness.client, self.path, _body(content, **body))

    def refusal(self, content: str, **body) -> tuple[int, str]:
        response = self.harness.client.post(self.path, json=_body(content, **body))
        return response.status_code, response.json()["detail"]

    def transcript(self) -> list[dict]:
        return self.harness.client.get(f"/api/conversations/{self.id}/messages").json()

    def contents(self) -> list[str]:
        return [message["content"] for message in self.transcript()]

    def end(self) -> None:
        self.harness.client.patch(f"/api/conversations/{self.id}", json={"status": "completed"})

    @property
    def corrections(self) -> SQLiteCorrectionStorageProvider:
        return SQLiteCorrectionStorageProvider(self.harness.session())

    def is_answering(self) -> bool:
        return get_turn_locks().is_held(self.id)


def _body(content: str, **body) -> dict:
    return {"content": content, "input_source": "keyboard", **body}


@pytest.fixture
def chat(tmp_path):
    with podcast_harness(tmp_path) as harness:
        model = RecordingSessionProvider()
        role_play = Chat(harness, model, install_session_provider(app, model))
        role_play.id = role_play.start()
        harness.client.post(f"/api/chat/{role_play.id}/open")
        yield role_play


def _exchange(chat, content: str = "Quiero un billete") -> tuple[int, int]:
    """Send a message; return its id and its reply's."""
    frames = chat.send(content)
    return frames[0]["message_id"], frames[-1]["message_id"]


def _audio_of(message_id: int):
    return get_settings().tts_cache_dir / f"{message_id}.wav"


# --- what a redo does ----------------------------------------------------------------------


def test_a_redo_replaces_the_message_and_its_reply(chat):
    opening = chat.transcript()[0]
    said_id, _reply_id = _exchange(chat)

    frames = chat.send("Quiero dos billetes", replaces_message_id=said_id)

    assert [frame.get("event") or [*frame][0] for frame in frames] == [
        "user_message_saved",
        "token",
        "token",
        "done",
    ]
    after = chat.transcript()
    assert after[0] == opening
    assert [message["id"] for message in after[1:]] == [
        frames[0]["message_id"],
        frames[-1]["message_id"],
    ]
    assert after[1]["content"] == "Quiero dos billetes"


def test_a_redo_takes_the_notes_and_tool_results_with_it(chat):
    said_id, reply_id = _exchange(chat)
    chat.corrections.save_feedback(said_id, [NOTE])
    conversations = chat.harness.conversations
    conversations.get_or_create_learning_result(reply_id, "grammar", None, lambda: "explained")

    chat.send("Quiero dos billetes", replaces_message_id=said_id)

    assert chat.corrections.list_feedback(chat.id) == []
    assert chat.harness.session().query(LearningToolResult).count() == 0


def test_a_redo_deletes_the_withdrawn_replys_audio(chat):
    said_id, reply_id = _exchange(chat)
    wait_until(lambda: chat.harness.conversations.get_message(reply_id).tts_audio_path)

    chat.send("Quiero dos billetes", replaces_message_id=said_id)

    assert not _audio_of(reply_id).exists()
    assert chat.harness.client.get(f"/api/audio/tts/{reply_id}").status_code == 404


def test_the_new_message_can_be_redone_too(chat):
    latest_id, _reply_id = _exchange(chat)

    for attempt in range(3):
        frames = chat.send(f"Intento {attempt}", replaces_message_id=latest_id)
        latest_id = frames[0]["message_id"]

    assert chat.contents()[1:] == ["Intento 2", "Buenos días"]


def test_a_redo_keeps_what_was_heard_and_that_it_was_reviewed(chat):
    said_id, _reply_id = _exchange(chat)
    spoken = {"input_source": "voice", "transcription_confidence": 0.41, "is_reviewed": True}

    frames = chat.send("Quiero dos billetes", replaces_message_id=said_id, **spoken)

    saved = chat.harness.conversations.get_message(frames[0]["message_id"])
    assert (saved.input_source, saved.transcription_confidence) == ("voice", 0.41)
    assert saved.is_low_confidence is False


def test_a_redo_streams_the_reply_as_the_model_makes_it(chat):
    """An ordinary message still waits for the whole reply; a redo does not (FR-071)."""
    said_id, _reply_id = _exchange(chat)
    chat.model.mid_reply_errors = [LLMError("gone", "The model stopped.", can_retry=False)]

    frames = chat.send("Quiero dos billetes", replaces_message_id=said_id)

    assert frames[1:] == [{"token": "Buenos"}, {"error": "The model stopped."}]


# --- what is refused -----------------------------------------------------------------------


def test_an_earlier_message_cannot_be_redone(chat):
    first_id, _reply_id = _exchange(chat)
    _exchange(chat, "Mañana")
    before = chat.transcript()

    assert chat.refusal("Hoy", replaces_message_id=first_id) == (409, NOT_LATEST)
    assert chat.transcript() == before


def test_a_message_of_another_chat_cannot_be_redone(chat):
    other_id, _reply_id = _exchange(chat)
    before = chat.transcript()
    other_chat = Chat(chat.harness, chat.model, chat.engine, chat.start())
    other_chat.send("Hola")

    assert other_chat.refusal("Hoy", replaces_message_id=other_id) == (409, NOT_LATEST)
    assert chat.transcript() == before


def test_an_ended_chat_refuses_a_redo_but_takes_a_message(chat):
    said_id, _reply_id = _exchange(chat)
    chat.end()
    before = chat.transcript()

    assert chat.refusal("Hoy", replaces_message_id=said_id) == (409, ENDED)
    assert chat.transcript() == before
    assert chat.send("Hola")[-1]["done"] is True


def test_an_unknown_chat_is_404(chat):
    chat.id = 9999

    assert chat.refusal("Hoy", replaces_message_id=1) == (404, "Conversation not found")


def test_a_refused_redo_frees_the_chat_at_once(chat):
    first_id, _reply_id = _exchange(chat)
    _exchange(chat, "Mañana")
    chat.refusal("Hoy", replaces_message_id=first_id)

    assert not chat.is_answering()


@pytest.mark.parametrize("is_redo", [False, True])
def test_two_sends_at_once_make_one_message_and_one_409(chat, is_redo):
    said_id, _reply_id = _exchange(chat)
    extra = {"replaces_message_id": said_id} if is_redo else {}
    gate = chat.model.gate()
    answers: list[list[dict]] = []
    first = threading.Thread(target=lambda: answers.append(chat.send("Dos", **extra)))
    first.start()
    wait_until(chat.is_answering)

    refused = chat.refusal("Tres", **extra)
    gate.set()
    first.join(timeout=5)

    assert refused == (409, BUSY)
    assert answers[0][-1]["done"] is True
    assert "Tres" not in chat.contents()


# --- when the reply comes too late ---------------------------------------------------------


def test_a_reply_that_comes_after_a_newer_message_is_not_stored(chat):
    said_id, _reply_id = _exchange(chat)
    gate = chat.model.gate()
    started = len(chat.model.log)
    answers: list[list[dict]] = []
    redo = threading.Thread(
        target=lambda: answers.append(chat.send("Dos", replaces_message_id=said_id))
    )
    redo.start()
    wait_until(lambda: len(chat.model.log) > started)

    chat.harness.conversations.save_message(chat.id, "user", "Tres")
    gate.set()
    redo.join(timeout=5)

    assert answers[0][-1] == {"done": True, "message_id": None, "is_superseded": True}
    assert chat.contents()[1:] == ["Dos", "Tres"]


# --- when something fails ------------------------------------------------------------------


class FailingPauseStorage(SQLiteCorrectionStorageProvider):
    def restore_pause_before(self, conversation_id, replaced_id, new_id) -> None:
        super().restore_pause_before(conversation_id, replaced_id, new_id)
        raise RuntimeError("the disk is full")


def test_a_failure_before_the_message_is_saved_changes_nothing(chat):
    said_id, reply_id = _exchange(chat)
    wait_until(lambda: chat.harness.conversations.get_message(reply_id).tts_audio_path)
    chat.corrections.set_pause_state(chat.id, attempts=1, awaiting_clarification=True)
    before = chat.transcript()
    failing = FailingPauseStorage(chat.harness.session())
    app.dependency_overrides[get_correction_storage] = lambda: failing
    app.dependency_overrides[get_storage] = lambda: SQLiteStorageProvider(failing._db)

    with pytest.raises(RuntimeError):
        chat.send("Quiero dos billetes", replaces_message_id=said_id)

    pause = chat.corrections.get_pause_state(chat.id)
    assert chat.transcript() == before
    assert (pause.consecutive_corrected_attempts, pause.awaiting_clarification) == (1, True)
    assert _audio_of(reply_id).exists()
    assert not chat.is_answering()


def test_audio_that_cannot_be_deleted_does_not_stop_the_redo(chat, monkeypatch):
    said_id, _reply_id = _exchange(chat)

    def refuse(_message_id):
        raise PermissionError("read-only folder")

    monkeypatch.setattr("app.conversation_turns.speech.discard_speech", refuse)

    assert chat.send("Dos", replaces_message_id=said_id)[-1]["done"] is True


def test_a_failed_reply_keeps_the_new_message_which_can_be_redone(chat):
    said_id, _reply_id = _exchange(chat)
    chat.model.errors = [LLMError("gone", "The model stopped.", can_retry=False)]

    frames = chat.send("Quiero dos billetes", replaces_message_id=said_id)

    assert frames[-1] == {"error": "The model stopped."}
    assert chat.contents()[1:] == ["Quiero dos billetes"]
    chat.send("Tres", replaces_message_id=frames[0]["message_id"])
    assert chat.contents()[1:] == ["Tres", "Buenos días"]


# --- when the client leaves ----------------------------------------------------------------


@pytest.mark.parametrize("spec_version", SPEC_VERSIONS)
@pytest.mark.parametrize("leave_at_frame", [BEFORE_ANY_FRAME, 1, 2])
@pytest.mark.parametrize("is_redo", [False, True])
async def test_a_client_that_leaves_frees_the_chat(chat, is_redo, leave_at_frame, spec_version):
    said_id, _reply_id = _exchange(chat)
    extra = {"replaces_message_id": said_id} if is_redo else {}

    await post_and_leave(app, chat.path, _body("Dos", **extra), leave_at_frame, spec_version)

    assert not chat.is_answering()


@pytest.mark.parametrize("is_redo", [False, True])
async def test_a_client_that_leaves_while_the_model_works_frees_the_chat(chat, is_redo):
    """The abandoned reply must not turn up later, under whatever was said since."""
    said_id, _reply_id = _exchange(chat)
    extra = {"replaces_message_id": said_id} if is_redo else {}
    gate = chat.model.gate()
    started = len(chat.model.log)
    client = LeavingClient(leave_at_frame=99, spec_version="2.3")
    request = asyncio.create_task(client.post(app, chat.path, _body("Dos", **extra)))
    while len(chat.model.log) == started:
        await asyncio.sleep(0.01)

    client.disconnect()
    await request
    was_answering = chat.is_answering()
    gate.set()
    frames = await asyncio.to_thread(chat.send, "Tres")

    assert not was_answering
    assert chat.contents()[-3:] == ["Dos", "Tres", "Buenos días"]
    assert frames[-1]["done"] is True
