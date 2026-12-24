"""012 T021, T074: upgrading a pre-012 database turns review on and rewrites nothing (FR-009).

Earlier conversations are not guided (FR-032).

The "before" database is built from the frozen 011 schema, never from the live ORM metadata,
which already holds the 012 columns.
"""

import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool

from app import database
from app.main import app
from tests.integration.conftest import _configure_sqlite

SCHEMA_011 = Path(__file__).resolve().parents[1] / "fixtures" / "schema_011.sql"
NOW = "2026-12-20 10:00:00.000000"
SEED_011 = (
    "INSERT INTO app_settings (id, llm_provider, llm_model, llm_effort, target_language, "
    "native_language, tts_voice, suggestion_count, whisper_model, correction_mode, "
    "conversation_level, summary_language, updated_at) VALUES (1, 'claude', 'sonnet', 'medium', "
    f"'de', 'en', 'de_DE-kerstin-low', 4, 'small', 'strict', 'beginner', 'native', '{NOW}')",
    "INSERT INTO conversations (id, scenario_id, scenario_title, target_language, "
    "native_language, status, started_at, ended_at, llm_model) VALUES "
    f"(1, 'order-coffee', 'Order a Coffee', 'de', 'en', 'ACTIVE', '{NOW}', NULL, 'sonnet')",
    "INSERT INTO messages (id, conversation_id, role, content, input_source, created_at, "
    "transcription_confidence, is_low_confidence) VALUES "
    f"(1, 1, 'ASSISTANT', 'Was darf es sein?', NULL, '{NOW}', NULL, NULL),"
    f"(2, 1, 'USER', 'Einen Kaffee, bitte.', 'VOICE', '{NOW}', 0.31, 1)",
)
PRESERVED_TABLES = ("app_settings", "conversations", "messages")


def _columns_011(table: str) -> list[str]:
    with sqlite3.connect(":memory:") as conn:
        conn.executescript(SCHEMA_011.read_text())
        return [row[1] for row in conn.execute(f"PRAGMA table_info({table})")]


def _snapshot(db_file: Path) -> dict[str, list[tuple]]:
    with sqlite3.connect(db_file) as conn:
        return {
            table: conn.execute(
                f"SELECT {', '.join(_columns_011(table))} FROM {table} ORDER BY id"
            ).fetchall()
            for table in PRESERVED_TABLES
        }


def _build_011_database(db_file: Path) -> None:
    with sqlite3.connect(db_file) as conn:
        conn.executescript(SCHEMA_011.read_text())
        for statement in SEED_011:
            conn.execute(statement)


@pytest.fixture
def upgraded(tmp_path: Path, monkeypatch):
    """(database file, its rows before the upgrade), after two starts of the app."""
    db_file = tmp_path / "pre-012.db"
    _build_011_database(db_file)
    before = _snapshot(db_file)
    engine = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    event.listen(engine, "connect", _configure_sqlite)
    monkeypatch.setattr(database, "_engine", engine)
    database.init_db()
    database.init_db()
    engine.dispose()
    return db_file, before


@pytest.fixture
def upgraded_client(upgraded):
    db_file, _before = upgraded
    engine = create_engine(
        f"sqlite:///{db_file}", connect_args={"check_same_thread": False}, poolclass=NullPool
    )
    event.listen(engine, "connect", _configure_sqlite)
    session = sessionmaker(bind=engine)()
    app.dependency_overrides[database.get_db] = lambda: session
    with TestClient(app) as client:
        yield client
    app.dependency_overrides.clear()
    session.close()


def test_the_fixture_has_no_review_setting():
    assert "review_before_sending" not in _columns_011("app_settings")


def test_every_earlier_value_is_kept(upgraded):
    db_file, before = upgraded

    assert _snapshot(db_file) == before


def test_an_existing_learner_gets_review_switched_on(upgraded_client):
    settings = upgraded_client.get("/api/settings").json()

    assert settings["review_before_sending"] is True


def test_the_earlier_conversation_still_opens(upgraded_client):
    messages = upgraded_client.get("/api/conversations/1/messages").json()

    assert [message["content"] for message in messages] == [
        "Was darf es sein?",
        "Einen Kaffee, bitte.",
    ]


def test_an_earlier_conversation_is_not_guided(upgraded_client):
    [conversation] = upgraded_client.get("/api/conversations").json()

    assert conversation["is_guided"] is False
    assert upgraded_client.get("/api/guided/1").status_code == 404


def test_the_upgrade_adds_the_guided_tables(upgraded):
    db_file, _before = upgraded

    with sqlite3.connect(db_file) as conn:
        tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master")}

    assert {"guided_goals", "guided_attempts", "guided_sessions"} <= tables
