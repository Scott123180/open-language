"""Reading a stored reply aloud in the background, into the shared speech cache.

A redo can withdraw a message while it is being spoken. Whichever ends last removes the file:
`keep_speech` when the message has gone, `discard_speech` when the file was already there.
"""

import logging
from collections.abc import Iterable
from pathlib import Path

from app.config import get_settings
from app.services.storage.base import StorageOpener, StorageProvider
from app.services.tts.base import TTSProvider

logger = logging.getLogger(__name__)


def schedule_speech(
    loop, open_storage: StorageOpener, tts: TTSProvider, message_id: int, text: str
):
    """Speak on a worker thread, which opens storage of its own once there is a file to keep.

    The request's storage would not do: its session is closed by then, and using it again
    checks out a connection that nobody returns.
    """
    audio_path = _speech_path(message_id)
    audio_path.parent.mkdir(parents=True, exist_ok=True)

    def _synthesize():
        tts.synthesize(text, audio_path)
        with open_storage() as storage:
            keep_speech(storage, message_id, audio_path)

    return loop.run_in_executor(None, _synthesize)


def keep_speech(storage: StorageProvider, message_id: int, audio_path: Path) -> bool:
    """Remember where the message's speech is, or delete it (False) if the message is gone."""
    is_kept = storage.set_tts_path(message_id, str(audio_path)) is not None
    if not is_kept:
        audio_path.unlink(missing_ok=True)
    return is_kept


def discard_speech(message_id: int) -> None:
    """Delete a withdrawn message's own file in the configured cache.

    Never the path stored in its row: a copied database still names the original's files.
    """
    _speech_path(message_id).unlink(missing_ok=True)


def discard_withdrawn_speech(message_ids: Iterable[int]) -> None:
    """After a redo. The exchange has gone, so a file that stays must not look like a failure."""
    for message_id in message_ids:
        try:
            discard_speech(message_id)
        except OSError as exc:
            logger.warning("Could not delete the speech of message %s: %s", message_id, exc)


def _speech_path(message_id: int) -> Path:
    return get_settings().tts_cache_dir / f"{message_id}.wav"
