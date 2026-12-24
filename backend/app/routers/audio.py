import asyncio
import logging
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Response, UploadFile

from app.config import get_settings
from app.conversation_turns import keep_speech
from app.practice_languages import PRACTICE_LANGUAGES
from app.services.audio.byte_ranges import RangeNotSatisfiableError, requested_range
from app.services.audio.conversion import convert_webm_to_wav
from app.services.factory import (
    get_message_voices,
    get_speech_for_language,
    get_storage,
    get_stt,
)
from app.services.storage.base import ConversationRecord, MessageRecord, StorageProvider
from app.services.stt.base import STTError, STTProvider, TranscriptionResult
from app.services.tts.base import MessageVoiceLookup, TTSProvider
from app.services.tts.selection import SpeechForLanguage

logger = logging.getLogger(__name__)

router = APIRouter(tags=["audio"])

WAV_MEDIA_TYPE = "audio/wav"
MESSAGE_NOT_FOUND = "Message not found"
ACCEPTS_RANGES = {"Accept-Ranges": "bytes"}
UNSUPPORTED_LANGUAGE = "Unsupported language"


@router.get("/audio/tts/{message_id}")
def get_tts_audio(
    message_id: int,
    range_header: str | None = Header(None, alias="Range"),
    storage: StorageProvider = Depends(get_storage),
    speech: SpeechForLanguage = Depends(get_speech_for_language),
    voices: MessageVoiceLookup = Depends(get_message_voices),
):
    message = storage.get_message(message_id)
    if message is None:
        raise HTTPException(status_code=404, detail=MESSAGE_NOT_FOUND)
    audio = _stored_speech(message) or _newly_spoken(message, storage, speech, voices)
    return _wav_response(audio, range_header)


def _newly_spoken(
    message: MessageRecord,
    storage: StorageProvider,
    speech: SpeechForLanguage,
    voices: MessageVoiceLookup,
) -> bytes:
    conversation = storage.get_conversation(message.conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    provider = _speech_provider(speech, voices, message, conversation)
    audio = _synthesize_and_cache(provider, storage, message)
    if audio is None:
        raise HTTPException(status_code=404, detail=MESSAGE_NOT_FOUND)
    return audio


def _wav_response(audio: bytes, range_header: str | None) -> Response:
    """The whole file, or the part a player asked for."""
    size = len(audio)
    try:
        part = requested_range(range_header, size)
    except RangeNotSatisfiableError:
        return Response(status_code=416, headers={"Content-Range": f"bytes */{size}"})
    if part is None:
        return Response(audio, media_type=WAV_MEDIA_TYPE, headers=ACCEPTS_RANGES)
    headers = {**ACCEPTS_RANGES, "Content-Range": f"bytes {part.first}-{part.last}/{size}"}
    content = audio[part.first : part.last + 1]
    return Response(content, status_code=206, media_type=WAV_MEDIA_TYPE, headers=headers)


def _speech_provider(
    speech: SpeechForLanguage,
    voices: MessageVoiceLookup,
    message: MessageRecord,
    conversation: ConversationRecord,
) -> TTSProvider:
    """A message with its own voice (a podcast host's line) is spoken in it, and only in it."""
    voice_key = voices.voice_for_message(message.id)
    if voice_key is None:
        return speech.provider_for(conversation.target_language)
    unavailable = voices.unavailable_message(message.id)
    return speech.provider_for_voice(conversation.target_language, voice_key, unavailable)


def _stored_speech(message: MessageRecord) -> bytes | None:
    if not message.tts_audio_path:
        return None
    return _bytes_if_present(Path(message.tts_audio_path))


def _bytes_if_present(audio_path: Path) -> bytes | None:
    """Read at once: a redo may delete the file before a streamed response would open it."""
    try:
        return audio_path.read_bytes()
    except FileNotFoundError:
        return None


def _synthesize_and_cache(
    provider: TTSProvider, storage: StorageProvider, message: MessageRecord
) -> bytes | None:
    """Speak the message and remember where its audio is; None if a redo withdrew it meanwhile."""
    cache_dir = get_settings().tts_cache_dir
    cache_dir.mkdir(parents=True, exist_ok=True)
    audio_path = cache_dir / f"{message.id}.wav"
    provider.synthesize(message.content, audio_path)
    if not keep_speech(storage, message.id, audio_path):
        return None
    return _bytes_if_present(audio_path)


@router.post("/audio/transcribe")
async def transcribe_audio(
    file: UploadFile = File(...),
    language: str | None = Form(None),
    stt: STTProvider = Depends(get_stt),
):
    logger.debug("Transcription requested with language hint %r", language)
    _require_supported_language(language)
    wav_path = _wav_from_upload(await file.read())
    result = await _transcribe_off_loop(stt, wav_path, language)
    if not result.text.strip():
        raise HTTPException(
            status_code=400,
            detail="Could not understand audio. Please speak clearly and try again.",
        )
    return {
        "text": result.text,
        "detected_language": result.detected_language,
        "confidence": result.confidence,
        "is_low_confidence": _is_low_confidence(result.confidence),
    }


def _require_supported_language(language: str | None) -> None:
    """The hint is a practice-language code; absent means auto-detect (research R7)."""
    if language is not None and language not in PRACTICE_LANGUAGES:
        raise HTTPException(status_code=422, detail=UNSUPPORTED_LANGUAGE)


def _wav_from_upload(audio_bytes: bytes) -> Path:
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Audio file is empty")
    try:
        return convert_webm_to_wav(audio_bytes)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except RuntimeError as e:
        raise HTTPException(
            status_code=422, detail="Audio processing failed. Please try again."
        ) from e


async def _transcribe_off_loop(
    stt: STTProvider, wav_path: Path, language: str | None
) -> TranscriptionResult:
    try:
        loop = asyncio.get_event_loop()
        return await loop.run_in_executor(None, stt.transcribe, wav_path, language)
    except STTError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    finally:
        wav_path.unlink(missing_ok=True)


def _is_low_confidence(confidence: float | None) -> bool:
    """None means "no information" and must never be gated (FR-010a); 0.0 must."""
    if confidence is None:
        return False
    return confidence < get_settings().low_confidence_threshold
