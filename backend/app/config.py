from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings

TTS_CACHE_FOLDER = "tts_cache"


class Settings(BaseSettings):
    db_path: Path = Path.home() / ".open-language" / "app.db"
    tts_voice: str = "es_ES-davefx-medium"
    voice_dir: Path = Path.home() / ".local" / "share" / "piper-voices"
    ollama_url: str = "http://localhost:11434"
    ollama_model: str = "llama3.1:8b"
    # Ollama's default 4,096-token context is too small for a long podcast episode, so a model
    # this size on disk or smaller asks for the larger window; bigger models keep the default.
    ollama_small_model_max_gb: float = 10
    ollama_small_model_context: int = 8192
    whisper_model: str = "base"
    whisper_device: str = "auto"
    low_confidence_threshold: float = 0.55
    correction_timeout_seconds: float = 8.0
    # From the send of a guided attempt; after it, the learner may retry or go on (012 FR-062).
    guided_check_timeout_seconds: float = 30.0
    # Set only in the copy that the meaning check gets, because it must judge the same words the
    # same way. Unset, a request says nothing about either (012 research R9, R10).
    structured_temperature: float | None = None
    ollama_request_timeout_seconds: float | None = None
    claude_executable: str = "claude"
    claude_workdir: Path = Path.home() / ".open-language" / "claude-workdir"
    claude_log_dir: Path = Path.home() / ".open-language" / "claude-logs"
    claude_request_timeout_seconds: float = 120.0
    # Summaries, show ideas and series memory read whole transcripts; corrections get their
    # own provider whose structured deadline is correction_timeout_seconds instead.
    claude_structured_timeout_seconds: float = 120.0
    session_max_live: int = 3
    session_idle_ttl_minutes: int = 30
    host: str = "127.0.0.1"
    port: int = 8000
    # Development leaves the frontend to Vite; only production serves the built copy.
    mode: Literal["development", "production"] = "development"

    model_config = {
        "env_prefix": "OPEN_LANGUAGE_",
        "env_file": ".env",
        "env_file_encoding": "utf-8",
    }

    @field_validator("db_path", "voice_dir", "claude_workdir", "claude_log_dir", mode="after")
    @classmethod
    def expand_user(cls, v: Path) -> Path:
        return v.expanduser()

    @property
    def tts_cache_dir(self) -> Path:
        """Beside the database, because speech is named by ids that each database starts at 1."""
        return self.db_path.parent / TTS_CACHE_FOLDER

    @property
    def is_production(self) -> bool:
        return self.mode == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
