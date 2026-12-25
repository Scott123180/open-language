"""Guided practice through the real app: a scratch database, scripted models, fake voices."""

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy.orm import Session, sessionmaker

from app.main import app
from app.services.factory import get_meaning_check, get_structured_llm
from app.services.storage.sqlite import SQLiteStorageProvider
from tests.support.accept_every_attempt import AcceptEveryAttempt
from tests.support.engine_overrides import install_session_provider
from tests.support.fake_speech import override_speech
from tests.support.podcast_harness import post_stream, serve_sessions
from tests.support.recording_session_provider import RecordingSession, RecordingSessionProvider
from tests.support.scratch_database import make_sessions
from tests.support.scripted_goal_llm import PAYMENT, PLATFORM, TICKETS, ScriptedGoalLLM

SCENARIO = "buy-train-ticket"


@dataclass
class GuidedHarness:
    client: TestClient
    partner: RecordingSessionProvider
    goals: ScriptedGoalLLM
    sessions: sessionmaker
    id: int = 0

    @property
    def conversations(self) -> SQLiteStorageProvider:
        """Storage on a session of the test's own, never shared with a request."""
        return SQLiteStorageProvider(self.sessions())

    def start(self, **body) -> int:
        request = {"scenario_id": SCENARIO, "is_guided": True, **body}
        return self.client.post("/api/conversations", json=request).json()["id"]

    def chat(self, action: str, body: dict | None = None) -> list[dict]:
        return post_stream(self.client, f"/api/chat/{self.id}/{action}", body)

    def chat_refusal(self, action: str, body: dict | None = None) -> tuple[int, str]:
        return _refusal(self.client.post(f"/api/chat/{self.id}/{action}", json=body))

    def guided(self, action: str, body: dict | None = None, method: str = "POST") -> Response:
        return self.client.request(method, f"/api/guided/{self.id}/{action}", json=body)

    def guided_refusal(self, action: str, body: dict | None = None) -> tuple[int, str]:
        return _refusal(self.guided(action, body))

    def state(self) -> dict:
        return self.client.get(f"/api/guided/{self.id}").json()

    def goal(self) -> dict:
        return _ok(self.guided("goal"))

    def attempt(self, content: str = "Quiero dos billetes.", **changes) -> dict:
        return _ok(self.guided("attempts", self.attempt_body(content, **changes)))

    def attempt_body(self, content: str = "Quiero dos billetes.", **changes) -> dict:
        body = {"attempt_id": "first", "round": self.state()["round"], "content": content}
        return {**body, "input_source": "keyboard", **changes}

    def end(self) -> None:
        self.client.patch(f"/api/conversations/{self.id}", json={"status": "completed"})

    def set(self, **settings) -> None:
        assert self.client.put("/api/settings", json=settings).status_code == 200

    def contents(self) -> list[str]:
        return [message.content for message in self.conversations.get_messages(self.id)]

    def told_to_partner(self) -> str:
        """Everything any session of the partner's model was given."""
        return "\n".join(line for session in self.partner.opened for line in _heard(session))


def _heard(session: RecordingSession) -> list[str]:
    pending = [turn.content for turns, _guidance in session.replies for turn in turns]
    guidance = [text for _turns, text in session.replies if text]
    return [*(turn.content for turn in session.history), *pending, *guidance, *session.openings]


def _ok(response: Response) -> dict:
    assert response.status_code == 200, response.text
    return response.json()


def _refusal(response: Response) -> tuple[int, str]:
    return response.status_code, response.json()["detail"]


@contextmanager
def guided_harness(tmp_path: Path) -> Iterator[GuidedHarness]:
    """A guided conversation that has not been opened yet."""
    sessions = make_sessions(tmp_path / "guided.db")
    opened: list[Session] = []
    serve_sessions(sessions, opened)
    partner, goals = RecordingSessionProvider(), ScriptedGoalLLM(TICKETS, PLATFORM, PAYMENT)
    install_session_provider(app, partner)
    app.dependency_overrides[get_structured_llm] = lambda: goals
    app.dependency_overrides[get_meaning_check] = AcceptEveryAttempt
    override_speech(app)
    try:
        with TestClient(app) as client:
            harness = GuidedHarness(client, partner, goals, sessions)
            harness.id = harness.start()
            yield harness
    finally:
        app.dependency_overrides.clear()
        for session in opened:
            session.close()
