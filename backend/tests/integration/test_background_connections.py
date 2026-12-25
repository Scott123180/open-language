"""Work that outlives its request returns its database connection (012, found in a live run).

These tests use the app's own `get_db` on a pooled file database, because that is where it broke:
every spoken reply kept a connection, and after 15 the pool was empty and every request failed.
"""

import asyncio
from collections.abc import Callable, Iterator
from dataclasses import dataclass

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app import database
from app.config import get_settings
from app.main import app
from app.services.factory import get_correction_llm, get_meaning_check, get_structured_llm
from app.services.tts.base import TTSError
from tests.integration.conversation_levels.level_harness import wait_until
from tests.support import podcast_harness as podcasts
from tests.support.accept_every_attempt import AcceptEveryAttempt
from tests.support.engine_overrides import install_session_provider
from tests.support.fake_speech import override_speech
from tests.support.leaving_client import post_and_leave
from tests.support.podcast_harness import post_stream
from tests.support.recording_session_provider import RecordingSessionProvider
from tests.support.scripted_goal_llm import PLATFORM, TICKET_HINTS, TICKETS, ScriptedGoalLLM
from tests.support.scripted_line_writer import ScriptedLineWriter
from tests.support.scripted_memory_llm import ScriptedMemoryLLM
from tests.support.scripted_summary_llm import ScriptedSummaryLLM

LINES = 16
"""One more than the pool holds: 5 connections and 10 of overflow."""


class RequestSessions:
    """What `get_db` opens. Tells when the last request has closed its session."""

    def __init__(self, engine: Engine) -> None:
        self._sessions = sessionmaker(bind=engine, class_=self._session_class())
        self._open = 0

    def __call__(self) -> Session:
        self._open += 1
        return self._sessions()

    def have_ended(self) -> bool:
        return self._open == 0

    def _session_class(self) -> type[Session]:
        requests = self

        class RequestSession(Session):
            def close(self) -> None:
                super().close()
                requests._open -= 1

        return RequestSession


class LateSpeech:
    """A voice that is still speaking when the request has long been answered."""

    voice_name = "late"

    def __init__(self, requests: RequestSessions, error: Exception | None) -> None:
        self._requests, self._error = requests, error
        self.spoken = 0

    def __call__(self, _voice_key: str) -> "LateSpeech":
        return self

    def synthesize(self, _text, output_path) -> None:
        wait_until(self._requests.have_ended)
        self.spoken += 1
        if self._error is not None:
            raise self._error
        output_path.write_bytes(b"speech")


@dataclass
class LiveApp:
    client: TestClient
    engine: Engine
    requests: RequestSessions

    def start(self, **body) -> int:
        request = {"scenario_id": "order-at-restaurant", **body}
        return self.client.post("/api/conversations", json=request).json()["id"]

    def spoken_file_of(self, message_id: int) -> str | None:
        with Session(self.engine) as session:
            query = "SELECT tts_audio_path FROM messages WHERE id = ?"
            return session.connection().exec_driver_sql(query, (message_id,)).scalar()

    def has_returned_every_connection(self) -> bool:
        return self.engine.pool.checkedout() == 0


@pytest.fixture
def live(tmp_path, monkeypatch) -> Iterator[LiveApp]:
    monkeypatch.setattr(get_settings(), "db_path", tmp_path / "live.db")
    get_settings().tts_cache_dir.mkdir()
    engine = database.create_db_engine()
    requests = RequestSessions(engine)
    monkeypatch.setattr("app.database._engine", engine)
    monkeypatch.setattr("app.database.SessionLocal", requests)
    monkeypatch.setattr("app.services.factory.SessionLocal", sessionmaker(bind=engine))
    install_session_provider(app, RecordingSessionProvider())
    override_speech(app)
    with TestClient(app) as client:
        yield LiveApp(client, engine, requests)
    app.dependency_overrides.clear()
    engine.dispose()


@pytest.fixture(params=[None, TTSError("no voice")], ids=["speech works", "speech fails"])
def speech(live, monkeypatch, request) -> LateSpeech:
    late = LateSpeech(live.requests, request.param)
    monkeypatch.setattr("tests.support.fake_speech.RecordingTtsBuilder", lambda: late)
    override_speech(app)
    return late


def _role_play(live: LiveApp) -> Callable[[], list[dict]]:
    path = f"/api/chat/{live.start()}/message"
    body = {"content": "Hola, buenos días", "input_source": "keyboard"}
    return lambda: post_stream(live.client, path, body)


def _guided_practice(live: LiveApp) -> Callable[[], list[dict]]:
    """The same answer, redone again and again: each redo gets a new spoken reply."""
    app.dependency_overrides[get_structured_llm] = lambda: ScriptedGoalLLM(TICKETS)
    app.dependency_overrides[get_meaning_check] = AcceptEveryAttempt
    chat_id = live.start(is_guided=True)
    guided, chat = f"/api/guided/{chat_id}", f"/api/chat/{chat_id}"
    post_stream(live.client, f"{chat}/open")
    state = live.client.post(f"{guided}/goal").json()

    def exchange() -> list[dict]:
        nonlocal state
        body = {"content": "Dos", "input_source": "keyboard", "attempt_id": "first"}
        body |= {"round": state["round"], "replaces_message_id": state["latest_learner_message_id"]}
        state = live.client.post(f"{guided}/attempts", json=body).json()
        return post_stream(live.client, f"{chat}/reply")

    return exchange


@pytest.mark.parametrize("practise", [_role_play, _guided_practice])
def test_many_spoken_replies_leave_no_connection_checked_out(live, speech, practise):
    exchange = practise(live)
    before = speech.spoken

    for line in range(1, LINES + 1):
        frames = exchange()
        assert frames[-1]["done"] is True
        wait_until(lambda line=line: speech.spoken >= before + line)

    wait_until(live.has_returned_every_connection)


def test_speech_that_ends_after_its_request_is_still_kept(live, monkeypatch):
    late = LateSpeech(live.requests, None)
    monkeypatch.setattr("tests.support.fake_speech.RecordingTtsBuilder", lambda: late)
    override_speech(app)

    reply_id = _role_play(live)()[-1]["message_id"]

    wait_until(lambda: live.spoken_file_of(reply_id))
    assert live.spoken_file_of(reply_id).endswith(f"{reply_id}.wav")


# --- the other work that outlives its request, or runs on another thread -------------------


def _podcast_lines(live: LiveApp) -> None:
    """Parts are spoken on the app's own worker while the line is on its way."""
    install_session_provider(app, ScriptedLineWriter())
    episode_id = podcasts.start_episode(live.client, "listen", "long")["conversation_id"]
    for _line in range(LINES):
        frames = post_stream(live.client, f"{podcasts.EPISODES}/{episode_id}/next")
        assert frames[-1]["done"] is True


def _series_memory(live: LiveApp) -> None:
    """A sign-off starts a catch-up in the background."""
    install_session_provider(app, ScriptedLineWriter())
    memory = ScriptedMemoryLLM()
    app.dependency_overrides[get_structured_llm] = lambda: memory
    shows = live.client.get(podcasts.CATALOG).json()["shows"]
    show = next(show for show in shows if show["show_id"] == podcasts.SERIES_SHOW)
    body = {"show": show, "format": "one_host", "length": "short", "kind": "series"}
    for episode in range(1, LINES + 1):
        episode_id = live.client.post(podcasts.EPISODES, json=body).json()["conversation_id"]
        post_stream(live.client, f"{podcasts.EPISODES}/{episode_id}/next")
        post_stream(live.client, f"{podcasts.EPISODES}/{episode_id}/end")
        wait_until(lambda episode=episode: len(memory.calls) >= episode)


def _session_warming(live: LiveApp) -> None:
    for _chat in range(LINES):
        assert live.client.post(f"/api/chat/{live.start()}/session").status_code == 202


def _corrections(live: LiveApp) -> None:
    live.client.put("/api/settings", json={"correction_mode": "gentle"})
    judge = ScriptedMemoryLLM()
    app.dependency_overrides[get_correction_llm] = lambda: judge
    exchange = _role_play(live)
    for _turn in range(LINES):
        assert exchange()[-1]["done"] is True
    assert len(judge.calls) == LINES


def _summaries(live: LiveApp) -> None:
    app.dependency_overrides[get_structured_llm] = ScriptedSummaryLLM
    for _chat in range(LINES):
        chat_id = live.start()
        for _turn in range(2):
            body = {"content": "Hola", "input_source": "keyboard"}
            post_stream(live.client, f"/api/chat/{chat_id}/message", body)
        summary = live.client.get(f"/api/conversations/{chat_id}/summary").json()
        assert summary["status"] == "ready"


def _guided_model_calls(live: LiveApp) -> None:
    """A goal, its hints, another goal, and a check, each in a chat of its own."""
    app.dependency_overrides[get_meaning_check] = AcceptEveryAttempt
    goals = ScriptedGoalLLM()
    app.dependency_overrides[get_structured_llm] = lambda: goals
    for _chat in range(LINES):
        goals.answers = [TICKETS, TICKET_HINTS, PLATFORM]
        chat_id = live.start(is_guided=True)
        guided = f"/api/guided/{chat_id}"
        post_stream(live.client, f"/api/chat/{chat_id}/open")
        goal_id = live.client.post(f"{guided}/goal").json()["goal"]["id"]
        hints = live.client.post(f"{guided}/goals/{goal_id}/hints", json={"opened": 1})
        swapped = live.client.post(f"{guided}/goal/swap", json={"goal_id": goal_id})
        body = {"content": "Hola", "input_source": "keyboard", "attempt_id": "a"}
        body["round"] = swapped.json()["round"]
        sent = live.client.post(f"{guided}/attempts", json=body)
        assert [hints.status_code, swapped.status_code, sent.status_code] == [200, 200, 200]


BACKGROUND_WORK = [
    _podcast_lines,
    _series_memory,
    _session_warming,
    _corrections,
    _summaries,
    _guided_model_calls,
]


@pytest.mark.parametrize("work", BACKGROUND_WORK, ids=lambda work: work.__name__.strip("_"))
def test_no_other_background_work_keeps_a_connection(live, work):
    work(live)

    wait_until(live.has_returned_every_connection)


async def test_clients_that_leave_during_a_reply_leave_no_connection_behind(live):
    body = {"content": "Hola", "input_source": "keyboard"}
    for _chat in range(LINES):
        await post_and_leave(app, f"/api/chat/{live.start()}/message", body, 1, "2.4")

    await asyncio.to_thread(wait_until, live.has_returned_every_connection)
