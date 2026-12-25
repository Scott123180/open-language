"""Unit tests for the 004 additions to app.config.Settings."""

from pathlib import Path

import pytest

from app.config import Settings

_APP_HOME = Path.home() / ".open-language"


@pytest.fixture()
def settings(monkeypatch) -> Settings:
    for name in (
        "OPEN_LANGUAGE_CLAUDE_EXECUTABLE",
        "OPEN_LANGUAGE_CLAUDE_WORKDIR",
        "OPEN_LANGUAGE_CLAUDE_LOG_DIR",
        "OPEN_LANGUAGE_CLAUDE_REQUEST_TIMEOUT_SECONDS",
        "OPEN_LANGUAGE_SESSION_MAX_LIVE",
        "OPEN_LANGUAGE_SESSION_IDLE_TTL_MINUTES",
    ):
        monkeypatch.delenv(name, raising=False)
    return Settings(_env_file=None)


def test_claude_executable_defaults_to_claude_on_path(settings):
    assert settings.claude_executable == "claude"


def test_claude_workdir_defaults_to_an_app_owned_directory(settings):
    assert settings.claude_workdir == _APP_HOME / "claude-workdir"


def test_claude_log_dir_defaults_to_a_sibling_of_the_workdir(settings):
    assert settings.claude_log_dir == _APP_HOME / "claude-logs"
    assert settings.claude_log_dir != settings.claude_workdir


def test_claude_request_timeout_defaults_to_two_minutes(settings):
    assert settings.claude_request_timeout_seconds == 120.0


def test_claude_structured_timeout_defaults_to_two_minutes(settings):
    assert settings.claude_structured_timeout_seconds == 120.0


def test_session_max_live_defaults_to_three(settings):
    assert settings.session_max_live == 3


def test_session_idle_ttl_defaults_to_thirty_minutes(settings):
    assert settings.session_idle_ttl_minutes == 30


def test_claude_executable_is_overridable_from_the_environment(monkeypatch):
    monkeypatch.setenv("OPEN_LANGUAGE_CLAUDE_EXECUTABLE", "/nonexistent")

    assert Settings(_env_file=None).claude_executable == "/nonexistent"


def test_claude_directories_expand_the_home_shortcut(monkeypatch):
    monkeypatch.setenv("OPEN_LANGUAGE_CLAUDE_WORKDIR", "~/cw")
    monkeypatch.setenv("OPEN_LANGUAGE_CLAUDE_LOG_DIR", "~/cl")

    configured = Settings(_env_file=None)

    assert configured.claude_workdir == Path.home() / "cw"
    assert configured.claude_log_dir == Path.home() / "cl"


def test_mode_defaults_to_development(monkeypatch):
    monkeypatch.delenv("OPEN_LANGUAGE_MODE", raising=False)

    assert Settings(_env_file=None).is_production is False


def test_production_mode_is_set_from_the_environment(monkeypatch):
    monkeypatch.setenv("OPEN_LANGUAGE_MODE", "production")

    assert Settings(_env_file=None).is_production is True


def test_an_unknown_mode_is_rejected(monkeypatch):
    monkeypatch.setenv("OPEN_LANGUAGE_MODE", "staging")

    with pytest.raises(ValueError):
        Settings(_env_file=None)


def test_small_local_models_get_an_8192_token_context_by_default():
    """011 R18: up to 10 GB on disk, which covers the 7–8B models beside an 8 GB GPU."""
    settings = Settings(_env_file=None)

    assert (settings.ollama_small_model_max_gb, settings.ollama_small_model_context) == (10, 8192)


def test_speech_is_kept_beside_the_database(monkeypatch):
    monkeypatch.setenv("OPEN_LANGUAGE_DB_PATH", "/scratch/run/app.db")

    assert Settings(_env_file=None).tts_cache_dir == Path("/scratch/run/tts_cache")


def test_speech_stays_in_the_app_folder_with_no_setting(monkeypatch):
    monkeypatch.delenv("OPEN_LANGUAGE_DB_PATH")

    assert Settings(_env_file=None).tts_cache_dir == _APP_HOME / "tts_cache"


def test_the_meaning_checks_settings_are_unset_for_everyone_else(settings):
    assert settings.structured_temperature is None
    assert settings.ollama_request_timeout_seconds is None
