"""The real app with a real model, on a scratch database, for the hand-run guided benchmarks.

Only the voice is a stand-in, because reading aloud is not measured and would cost time. The
provider is chosen as a learner chooses it, on Settings.
"""

from collections import Counter
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path

from fastapi import Depends
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from app.main import app
from app.services import factory
from app.services.llm.base import ChatMessage, StructuredLLMProvider
from app.services.storage.base import AppSettingsRecord
from app.services.storage.sqlite import SQLiteStorageProvider
from tests.integration.guided_practice.benchmark_results import MODEL, PROVIDER
from tests.integration.guided_practice.guided_player import PlayedChat
from tests.support.engine_overrides import install_session_engine_only
from tests.support.fake_speech import override_speech
from tests.support.podcast_harness import serve_sessions
from tests.support.scratch_database import make_sessions

STRUCTURED_CALLS = "structured calls"
PARTNER_LINES = "partner lines"


class _CountedStructuredLLM(StructuredLLMProvider):
    def __init__(self, provider: StructuredLLMProvider, calls: Counter) -> None:
        self._provider, self._calls = provider, calls

    def chat_json(self, messages: list[ChatMessage], schema: dict) -> str:
        self._calls[STRUCTURED_CALLS] += 1
        return self._provider.chat_json(messages, schema)


@dataclass
class RealGuidedApp:
    client: TestClient
    sessions: sessionmaker
    calls: Counter = field(default_factory=Counter)

    @property
    def storage(self) -> SQLiteStorageProvider:
        return SQLiteStorageProvider(self.sessions())

    def start(
        self, scenario: str, language: str, level: str = "natural", is_guided: bool = True
    ) -> PlayedChat:
        self._choose(target_language=language, conversation_level=level)
        body = {"scenario_id": scenario, "is_guided": is_guided}
        created = self.client.post("/api/conversations", json=body)
        assert created.status_code == 201, created.text
        return PlayedChat(self.client, created.json()["id"], self._count_line)

    def _count_line(self) -> None:
        self.calls[PARTNER_LINES] += 1

    def count(self) -> dict[str, int]:
        """Calls to the model. A session that the provider had to repeat counts once."""
        return dict(self.calls)

    def choose_model(self) -> None:
        self._choose(llm_provider=PROVIDER, llm_model=MODEL)

    def _choose(self, **settings) -> None:
        answer = self.client.put("/api/settings", json=settings)
        assert answer.status_code == 200, answer.text


def _count_calls(calls: Counter) -> None:
    def structured(
        chosen: AppSettingsRecord = Depends(factory.get_app_settings),
    ) -> StructuredLLMProvider:
        return _CountedStructuredLLM(factory.get_structured_llm(chosen), calls)

    def check(
        chosen: AppSettingsRecord = Depends(factory.get_app_settings),
    ) -> StructuredLLMProvider:
        return _CountedStructuredLLM(factory.get_meaning_check_llm(chosen), calls)

    app.dependency_overrides[factory.get_structured_llm] = structured
    app.dependency_overrides[factory.get_meaning_check_llm] = check


@contextmanager
def real_guided_app(tmp_path: Path) -> Iterator[RealGuidedApp]:
    sessions = make_sessions(tmp_path / "benchmark.db")
    opened: list[Session] = []
    serve_sessions(sessions, opened)
    override_speech(app)
    engine = install_session_engine_only(app)
    try:
        with TestClient(app, raise_server_exceptions=False) as client:
            real = RealGuidedApp(client, sessions)
            _count_calls(real.calls)
            real.choose_model()
            yield real
    finally:
        engine.close()
        app.dependency_overrides.clear()
        for session in opened:
            session.close()
