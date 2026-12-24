"""012 T071: `resume` and `GET` for a guided conversation (contracts/api.md §4)."""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.database import get_db
from app.guided_practice.services.sqlite_storage import SQLiteGuidedStorage
from app.guided_practice.services.storage import AttemptDraft
from app.main import app
from app.services.storage.sqlite import SQLiteStorageProvider
from tests.support.guided_records import GOAL, new_conversation, typed
from tests.support.scratch_database import make_sessions


def _now() -> datetime:
    return datetime.now(UTC)


@pytest.fixture
def sessions(tmp_path):
    return make_sessions(tmp_path / "guided.db")


@pytest.fixture
def client(sessions):
    def own_session():
        session = sessions()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = own_session
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture
def chat(sessions):
    with sessions() as session:
        yield SQLiteStorageProvider(session)


@pytest.fixture
def guided(sessions):
    with sessions() as session:
        yield SQLiteGuidedStorage(session, _now)


@pytest.fixture
def chat_id(chat) -> int:
    return new_conversation(chat).id


def _attempt(replaces_message_id: int | None = None) -> AttemptDraft:
    deadline = _now() + timedelta(seconds=30)
    return AttemptDraft("first", typed("Quiero dos."), deadline, replaces_message_id)


def _read(client: TestClient, chat_id: int) -> dict:
    return client.get(f"/api/guided/{chat_id}").json()


def _resume(client: TestClient, chat_id: int) -> dict:
    return client.post(f"/api/guided/{chat_id}/resume").json()


def test_a_new_chat_asks_for_the_opening_line(client, chat_id):
    state = _read(client, chat_id)

    assert (state["next_step"], state["goal"], state["attempt"]) == ("open", None, None)
    assert (state["last_message_id"], state["state_number"], state["round"]) == (None, 0, 0)
    assert (state["outcomes"], state["joined"]) == ({}, None)


def test_an_opened_chat_asks_for_a_goal(client, chat, chat_id):
    line = chat.save_message(chat_id, "assistant", "¿Qué desea?")

    state = _resume(client, chat_id)

    assert (state["next_step"], state["last_message_id"]) == ("goal", line.id)


def test_a_reopened_chat_shows_its_goal_again(client, chat, guided, chat_id):
    line = chat.save_message(chat_id, "assistant", "¿Qué desea?")
    goal = guided.save_goal(chat_id, line.id, GOAL)

    state = _resume(client, chat_id)

    assert (state["next_step"], state["goal"]["id"]) == ("answer", goal.id)
    assert state["goal"]["text"] == GOAL.text


def test_a_reopened_chat_shows_an_attempt_being_checked(client, chat, guided, chat_id):
    guided.save_goal(chat_id, chat.save_message(chat_id, "assistant", "¿Sí?").id, GOAL)
    guided.store_attempt(chat_id, _attempt(), 0)

    state = _resume(client, chat_id)

    assert (state["next_step"], state["attempt"]["attempt_id"]) == ("check", "first")


def test_resume_drops_an_unfinished_redo_and_reading_does_not(client, chat, guided, chat_id):
    guided.save_goal(chat_id, chat.save_message(chat_id, "assistant", "¿Sí?").id, GOAL)
    joined = guided.join(chat_id, guided.store_attempt(chat_id, _attempt(), 0).check)
    guided.store_attempt(chat_id, _attempt(replaces_message_id=joined.message_id), 0)

    read, resumed = _read(client, chat_id), _resume(client, chat_id)

    assert read["attempt"]["replaces_message_id"] == joined.message_id
    assert (resumed["attempt"], resumed["next_step"]) == (None, "reply")
    assert resumed["latest_learner_message_id"] == joined.message_id
    assert resumed["outcomes"] == {str(joined.message_id): "met"}


def test_only_resume_raises_the_counters(client, chat_id):
    first, second = _resume(client, chat_id), _resume(client, chat_id)
    read = _read(client, chat_id)

    assert [(s["state_number"], s["round"]) for s in (first, second, read)] == [
        (1, 1),
        (2, 2),
        (2, 2),
    ]


@pytest.mark.parametrize("ask", [_read, _resume])
def test_an_ended_chat_still_answers_without_a_goal(client, chat, guided, chat_id, ask):
    guided.save_goal(chat_id, chat.save_message(chat_id, "assistant", "¿Sí?").id, GOAL)
    chat.complete_conversation(chat_id)

    state = ask(client, chat_id)

    assert (state["next_step"], state["goal"], state["answered_goal"]) == ("none", None, None)


@pytest.mark.parametrize(("method", "path"), [("GET", ""), ("POST", "/resume")])
def test_a_roleplay_and_an_unknown_chat_are_not_found(client, chat, method, path):
    roleplay_id = new_conversation(chat, is_guided=False).id

    for conversation_id in (roleplay_id, 999):
        response = client.request(method, f"/api/guided/{conversation_id}{path}")
        assert (response.status_code, response.json()) == (
            404,
            {"detail": "Conversation not found"},
        )
