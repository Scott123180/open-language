"""PhraseSpeech: the full phrase of a goal, read aloud in the practice language (FR-050)."""

import hashlib
import tempfile
from pathlib import Path

from app.config import get_settings
from app.guided_practice.services.storage import GuidedStorage, HintsClosedError, require_goal
from app.services.tts.base import TTSProvider
from app.services.tts.selection import SpeechForLanguage

PHRASES_FOLDER = "phrases"
ALL_HINTS = 3


class PhraseSpeech:
    def __init__(self, storage: GuidedStorage, speech: SpeechForLanguage) -> None:
        self._storage = storage
        self._speech = speech

    def speak(self, conversation_id: int, goal_id: int, language: str) -> Path:
        """The WAV file. Raises VoiceUnavailable: no other voice ever speaks instead."""
        goal = require_goal(self._storage, conversation_id, goal_id)
        if goal.hints is None or goal.hints_opened < ALL_HINTS:
            raise HintsClosedError("Open the full phrase first.")
        provider = self._speech.provider_for(language)
        path = _phrase_path(self._speech.voice_key(language), goal.hints.phrase)
        if not path.exists():
            _synthesize_whole(provider, goal.hints.phrase, path)
        return path


def _phrase_path(voice_key: str, phrase: str) -> Path:
    digest = hashlib.sha256(f"{voice_key}\n{phrase}".encode()).hexdigest()
    return get_settings().tts_cache_dir / PHRASES_FOLDER / f"{digest}.wav"


def _synthesize_whole(provider: TTSProvider, phrase: str, path: Path) -> None:
    """The file gets its name only when it is complete, as a second press may come meanwhile."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as unfinished:
        spoken = Path(unfinished) / path.name
        provider.synthesize(phrase, spoken)
        spoken.replace(path)
