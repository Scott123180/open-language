"""T036: chat routes run on conversation sessions that stay live between turns."""

import datetime
import json
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.corrections.services.strategies import NULL_TURN_PLAN, CorrectionStrategy, TurnPlan
from app.database import get_db
from app.main import app
from app.services.factory import (
    get_app_settings,
    get_background_sessions,
    get_correction_strategy,
    get_helper_sessions,
    get_scenario_provider,
    get_session_provider,
)
from app.services.helper_sessions import HelperSessionStore
from app.services.llm.base import LLMError
from app.services.llm.claude_code import ClaudeCodeLLMProvider
from app.services.llm.ollama import OllamaLLMProvider
from app.services.llm.ollama_residency import OllamaResidency
from app.services.llm.selection_types import LLMSelection
from app.services.scenario.static import StaticScenarioProvider
from app.services.storage.base import AppSettingsRecord
from tests.support.engine_overrides import install_session_provider
from tests.support.fake_availability import FakeAvailability
from tests.support.fake_ollama_client import ScriptedOllamaClient
from tests.support.fake_speech import override_speech
from tests.support.recording_session_provider import RecordingSessionProvider
from tests.support.scratch_database import make_sessions
from tests.support.scripted_claude_runner import ScriptedClaudeCodeRunner, success_turn

_SETTINGS = AppSettingsRecord(
    llm_model="llama3.1",
    target_language="es",
    native_language="en",
    suggestion_count=1,
    whisper_model="base",
    updated_at=datetime.datetime.now(datetime.UTC),
)
GENTLE_SUFFIX = " Recast any mistake naturally."
_WAIT_SECONDS = 2.0


class ScriptedStrategy(CorrectionStrategy):
    """Returns the queued plans in order, then the null plan."""

    def __init__(self) -> None:
        self.plans: list[TurnPlan] = []

    async def plan_turn(self, context) -> TurnPlan:
        return self.plans.pop(0) if self.plans else NULL_TURN_PLAN


class Harness:
    def __init__(self, client, provider, engine, strategy) -> None:
        self.client = client
        self.provider = provider
        self.engine = engine
        self.strategy = strategy

    def new_conversation(self) -> int:
        response = self.client.post("/api/conversations", json={"scenario_id": "buy-train-ticket"})
        return response.json()["id"]

    def open(self, conversation_id: int) -> list[dict]:
        return self._stream(f"/api/chat/{conversation_id}/open", None)

    def send(self, conversation_id: int, content: str, **extra) -> list[dict]:
        body = {"content": content, "input_source": "keyboard", **extra}
        return self._stream(f"/api/chat/{conversation_id}/message", body)

    def ask_helper(self, message: str, helper_session_id: str = "helper-1") -> list[dict]:
        body = {
            "message": message,
            "helper_session_id": helper_session_id,
            "conversation_id": self.new_conversation(),
        }
        return self._stream("/api/chat/helper", body)

    def _stream(self, url: str, body: dict | None) -> list[dict]:
        with self.client.stream("POST", url, json=body) as response:
            response.read()
            return [
                json.loads(line[len("data: ") :])
                for line in response.text.splitlines()
                if line.startswith("data: ")
            ]


def _per_request_sessions(tmp_path: Path, opened: list):
    """A session is handed out per request, as in production: the background TTS thread
    outlives its request, so one shared SQLAlchemy session would collide with the next."""
    sessions = make_sessions(tmp_path / "sessions.db")

    def new_session():
        opened.append(sessions())
        return opened[-1]

    return new_session


def _install_chat_overrides(new_session, strategy: ScriptedStrategy) -> None:
    helper_store = HelperSessionStore()
    app.dependency_overrides[get_scenario_provider] = lambda: StaticScenarioProvider()
    app.dependency_overrides[get_db] = lambda: new_session()
    app.dependency_overrides[get_background_sessions] = lambda: new_session
    app.dependency_overrides[get_app_settings] = lambda: _SETTINGS
    override_speech(app)
    app.dependency_overrides[get_correction_strategy] = lambda: strategy
    app.dependency_overrides[get_helper_sessions] = lambda: helper_store


@pytest.fixture()
def harness(tmp_path: Path):
    opened: list = []
    provider = RecordingSessionProvider()
    strategy = ScriptedStrategy()
    conversation_engine = install_session_provider(app, provider)
    _install_chat_overrides(_per_request_sessions(tmp_path, opened), strategy)
    with TestClient(app) as client:
        yield Harness(client, provider, conversation_engine, strategy)
    app.dependency_overrides.clear()
    for session in opened:
        session.close()


def _wait_until(condition) -> None:
    deadline = time.monotonic() + _WAIT_SECONDS
    while not condition():
        assert time.monotonic() < deadline, "condition never became true"
        time.sleep(0.01)


def _pending_ids(session) -> list[list[str]]:
    return [[turn.turn_id for turn in pending] for pending, _ in session.replies]


class TestRoleplayTurns:
    def test_consecutive_turns_reuse_one_session(self, harness):
        conversation_id = harness.new_conversation()
        harness.open(conversation_id)

        harness.send(conversation_id, "Hola")
        harness.send(conversation_id, "Un billete")

        [session] = harness.provider.opened
        assert len(session.replies) == 2
        assert [turn.content for turn in session.replies[1][0]] == ["Un billete"]

    def test_the_opening_line_is_acknowledged_under_its_saved_id(self, harness):
        conversation_id = harness.new_conversation()

        events = harness.open(conversation_id)

        assert harness.provider.opened[0].acknowledged == [f"m{events[-1]['message_id']}"]

    def test_after_a_pool_reset_the_next_turn_rebuilds_with_one_generation(self, harness):
        conversation_id = harness.new_conversation()
        harness.open(conversation_id)
        harness.send(conversation_id, "Hola")
        replies_before = harness.provider.reply_count

        harness.engine.close()
        harness.send(conversation_id, "Un billete")

        rebuilt = harness.provider.opened[-1]
        assert len(harness.provider.opened) == 2
        assert harness.provider.reply_count == replies_before + 1
        assert [turn.role for turn in rebuilt.history] == ["assistant", "user", "assistant"]

    def test_strict_pause_then_retry_reuses_session_with_merged_pending_turns(self, harness):
        conversation_id = harness.new_conversation()
        harness.open(conversation_id)
        harness.strategy.plans = [TurnPlan(generate_reply=False), NULL_TURN_PLAN]

        paused = harness.send(conversation_id, "Yo es cansado")
        harness.send(conversation_id, "Yo estoy cansado")

        [session] = harness.provider.opened
        assert paused[-1] == {"done": True, "message_id": None}
        [(pending, _guidance)] = session.replies
        assert [turn.content for turn in pending] == ["Yo es cansado", "Yo estoy cansado"]

    def test_gentle_guidance_reaches_only_its_own_turn(self, harness):
        conversation_id = harness.new_conversation()
        harness.open(conversation_id)
        harness.strategy.plans = [TurnPlan(reply_prompt_suffix=GENTLE_SUFFIX)]

        harness.send(conversation_id, "Yo es cansado")
        harness.send(conversation_id, "Gracias")

        [session] = harness.provider.opened
        assert [guidance for _, guidance in session.replies] == [GENTLE_SUFFIX, None]


class TestWarmEndpoint:
    def test_warming_is_scheduled_once_then_reported_live(self, harness):
        conversation_id = harness.new_conversation()

        first = harness.client.post(f"/api/chat/{conversation_id}/session")
        _wait_until(lambda: harness.provider.opened and harness.provider.opened[0].warm_count)
        second = harness.client.post(f"/api/chat/{conversation_id}/session")

        assert (first.status_code, first.json()) == (202, {"status": "warming"})
        assert (second.status_code, second.json()) == (202, {"status": "live"})
        assert [session.warm_count for session in harness.provider.opened] == [1]

    def test_unknown_conversation_is_404(self, harness):
        response = harness.client.post("/api/chat/99999/session")

        assert (response.status_code, response.json()) == (
            404,
            {"detail": "Conversation not found"},
        )

    def test_completed_conversation_is_409(self, harness):
        conversation_id = harness.new_conversation()
        harness.client.patch(f"/api/conversations/{conversation_id}", json={"status": "completed"})

        response = harness.client.post(f"/api/chat/{conversation_id}/session")

        assert (response.status_code, response.json()) == (
            409,
            {"detail": "This conversation has ended."},
        )

    def test_a_failed_warm_up_is_never_reported(self, harness):
        conversation_id = harness.new_conversation()
        harness.provider.open_session = _raise_on_open

        response = harness.client.post(f"/api/chat/{conversation_id}/session")

        assert (response.status_code, response.json()) == (202, {"status": "warming"})


def _raise_on_open(key, standing_prompt, history):
    raise LLMError("claude is not signed in", can_retry=False)


def test_completing_a_conversation_closes_its_session(harness):
    conversation_id = harness.new_conversation()
    harness.open(conversation_id)

    harness.client.patch(f"/api/conversations/{conversation_id}", json={"status": "completed"})

    assert harness.provider.opened[0].is_closed


class TestHelperTurns:
    def test_helper_turns_reuse_a_session_keyed_by_helper_id(self, harness):
        harness.ask_helper("How do I say hello?")
        harness.ask_helper("And goodbye?")

        [session] = harness.provider.opened
        assert _pending_ids(session) == [["h0"], ["h2"]]
        assert session.acknowledged == ["h1", "h3"]

    def test_the_helper_is_never_warmed_in_advance(self, harness):
        harness.ask_helper("How do I say hello?")

        assert harness.provider.opened[0].warm_count == 0


class TestSwitchingMidConversation:
    """T069: a changed provider or effort rebuilds the session from saved history."""

    @pytest.fixture()
    def switchable(self, harness):
        providers = {"ollama": harness.provider, "claude": RecordingSessionProvider()}
        providers["claude"].selection = LLMSelection("claude", "sonnet")
        providers["claude"].effort = "low"
        current = {"id": "ollama"}
        app.dependency_overrides[get_session_provider] = lambda: providers[current["id"]]
        return providers, current

    def test_switching_provider_rebuilds_with_the_full_saved_history(self, harness, switchable):
        providers, current = switchable
        conversation_id = harness.new_conversation()
        harness.open(conversation_id)
        harness.send(conversation_id, "Hola")

        current["id"] = "claude"
        harness.send(conversation_id, "Un billete")

        [rebuilt] = providers["claude"].opened
        assert [turn.role for turn in rebuilt.history] == ["assistant", "user", "assistant"]
        assert [[t.content for t in pending] for pending, _ in rebuilt.replies] == [["Un billete"]]
        assert providers["ollama"].opened[0].is_closed

    def test_changing_only_effort_rebuilds(self, harness, switchable):
        providers, current = switchable
        current["id"] = "claude"
        conversation_id = harness.new_conversation()
        harness.open(conversation_id)

        providers["claude"].effort = "high"
        harness.send(conversation_id, "Hola")

        assert len(providers["claude"].opened) == 2
        assert providers["claude"].opened[0].is_closed


# --- 012 T052: the model forgets a withdrawn exchange (FR-021, SC-004, research R6) --------

WITHDRAWN, WITHDRAWN_REPLY = "Quiero cien billetes", "¿Cien billetes? ¡Qué barbaridad!"
NEW, LATER = "Quiero dos billetes", "Para mañana"


class OllamaBackend:
    """The real Ollama session over a scripted client."""

    def __init__(self) -> None:
        self._client = ScriptedOllamaClient()
        self.provider = OllamaLLMProvider(self._client, "llama3.2", OllamaResidency(30))

    def answer_next_with(self, text: str) -> None:
        self._client.answer_with(text)

    def set_failing(self, is_failing: bool) -> None:
        self._client.fail_with(ConnectionError("daemon stopped") if is_failing else None)

    def known_at_the_last_reply(self) -> str:
        return json.dumps(self._client.chat_calls[-1]["messages"], ensure_ascii=False)


class ClaudeBackend:
    """The real Claude Code session over a scripted process, which remembers all it was sent."""

    def __init__(self) -> None:
        self._runner = ScriptedClaudeCodeRunner()
        self.provider = ClaudeCodeLLMProvider(
            self._runner, FakeAvailability(), Settings(_env_file=None), "sonnet", "low"
        )

    def answer_next_with(self, text: str) -> None:
        self._runner.session_turns = [success_turn(text)]

    def set_failing(self, is_failing: bool) -> None:
        self._runner.is_dead = is_failing

    def known_at_the_last_reply(self) -> str:
        argv, _log_path = self._runner.spawns[-1]
        sent = self._runner.processes[-1].sent_messages
        return "\n".join([*argv, *(message["message"]["content"] for message in sent)])


class TestRedoIsForgotten:
    @pytest.fixture(params=[OllamaBackend, ClaudeBackend])
    def backend(self, harness, request):
        backend = request.param()
        app.dependency_overrides[get_session_provider] = lambda: backend.provider
        return backend

    def _assert_forgotten(self, backend, *said: str) -> None:
        known = backend.known_at_the_last_reply()
        assert WITHDRAWN not in known
        assert WITHDRAWN_REPLY not in known
        assert all(content in known for content in said)

    def test_a_redo_and_the_next_turn_know_nothing_of_the_old_exchange(self, harness, backend):
        conversation_id = harness.new_conversation()
        harness.open(conversation_id)
        harness.send(conversation_id, "Hola")
        backend.answer_next_with(WITHDRAWN_REPLY)
        withdrawn = harness.send(conversation_id, WITHDRAWN)
        assert "".join(f.get("token", "") for f in withdrawn) == WITHDRAWN_REPLY
        backend.answer_next_with("Muy bien.")

        harness.send(conversation_id, NEW, replaces_message_id=withdrawn[0]["message_id"])

        self._assert_forgotten(backend, "Hola", NEW)
        harness.send(conversation_id, LATER)
        self._assert_forgotten(backend, "Hola", NEW, LATER)

    def test_a_message_whose_reply_failed_is_forgotten_too(self, harness, backend):
        conversation_id = harness.new_conversation()
        harness.open(conversation_id)
        backend.set_failing(True)
        failed = harness.send(conversation_id, WITHDRAWN)
        assert "error" in failed[-1]
        backend.set_failing(False)

        harness.send(conversation_id, NEW, replaces_message_id=failed[0]["message_id"])

        self._assert_forgotten(backend, NEW)
