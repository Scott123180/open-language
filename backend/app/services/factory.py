import random
import time
from collections.abc import Callable, Iterator, Mapping
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from functools import lru_cache, partial

from fastapi import Depends
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.conversation_levels import ConversationLevel
from app.conversation_summary import SpeakerNames
from app.conversation_summary.services.sqlite_storage import SQLiteSummaryStorage
from app.conversation_summary.services.storage import SummaryStorage
from app.conversation_turns import TurnLocks, discard_withdrawn_speech
from app.corrections import build_correction_strategy
from app.corrections.services.evaluator import LlmCorrectionEvaluator
from app.corrections.services.sqlite_storage import SQLiteCorrectionStorageProvider
from app.corrections.services.storage import CorrectionStorageProvider
from app.corrections.services.strategies import CorrectionStrategy
from app.database import SessionLocal, get_db
from app.flashcards.services.sqlite_storage import SQLiteFlashcardStorageProvider
from app.flashcards.services.storage import FlashcardStorageProvider
from app.guided_practice.services.attempts import CheckTime, GuidedAttempts
from app.guided_practice.services.goal_writer import GoalWriter
from app.guided_practice.services.goals import GoalComposer, GuidedGoals, ScenarioGoalComposer
from app.guided_practice.services.hint_writer import HintWriter
from app.guided_practice.services.hints import (
    ConversationHintComposer,
    GuidedHints,
    HintComposer,
)
from app.guided_practice.services.meaning_check import MeaningCheck, StructuredMeaningCheck
from app.guided_practice.services.once_per_key import OncePerKey
from app.guided_practice.services.phrase_speech import PhraseSpeech
from app.guided_practice.services.practice import GuidedPractice
from app.guided_practice.services.sqlite_storage import SQLiteGuidedStorage
from app.guided_practice.services.storage import GuidedStorage
from app.podcasts.services.casting import HostCaster
from app.podcasts.services.episode_endings import EpisodeEndings
from app.podcasts.services.series_memory import (
    KeeperEndings,
    MemoryCatchUps,
    MemoryStores,
    SeriesMemoryKeeper,
    StoresFactory,
)
from app.podcasts.services.series_storage import SeriesStorage, ShowLibraryStorage
from app.podcasts.services.speaker_views import PodcastMessageVoices, PodcastSpeakerNames
from app.podcasts.services.spoken_parts import SpokenParts
from app.podcasts.services.sqlite_series_storage import (
    SQLiteSeriesStorage,
    SQLiteShowLibraryStorage,
)
from app.podcasts.services.sqlite_storage import SQLitePodcastStorage
from app.podcasts.services.storage import PodcastStorage
from app.podcasts.services.subject_check import SubjectCheck
from app.podcasts.services.subject_suggestions import SubjectSuggester
from app.podcasts.services.surprise import RecentSurprises
from app.practice_languages import voice_for, voice_unavailable_message
from app.services.conversation import (
    ConversationEngine,
    ConversationSessionPool,
    SessionCapableProvider,
)
from app.services.helper_sessions import HelperSessionStore
from app.services.llm.availability import ProviderAvailabilityChecker
from app.services.llm.base import LLMProvider, StructuredLLMProvider
from app.services.llm.registry import (
    ConfiguredLLMProvider,
    build_availability_checkers,
    build_llm_provider,
)
from app.services.llm.selection_types import LLMSelection
from app.services.scenario.base import ScenarioProvider
from app.services.scenario.static import StaticScenarioProvider
from app.services.storage.base import AppSettingsRecord, StorageOpener, StorageProvider
from app.services.storage.sqlite import SQLiteStorageProvider
from app.services.stt.base import STTProvider
from app.services.tts.base import MessageVoiceLookup, TTSProvider, VoiceInstallation
from app.services.tts.selection import SpeechForLanguage


def _utc_now() -> datetime:
    return datetime.now(UTC)


@lru_cache
def _get_scenario_provider() -> ScenarioProvider:
    return StaticScenarioProvider()


def get_scenario_provider() -> ScenarioProvider:
    return _get_scenario_provider()


@lru_cache
def _get_helper_sessions() -> HelperSessionStore:
    return HelperSessionStore()


def get_helper_sessions() -> HelperSessionStore:
    return _get_helper_sessions()


@lru_cache
def get_conversation_engine() -> ConversationEngine:
    """One engine per process: its pool holds every live conversation session."""
    settings = get_settings()
    pool = ConversationSessionPool(
        settings.session_max_live,
        timedelta(minutes=settings.session_idle_ttl_minutes),
        clock=_utc_now,
    )
    return ConversationEngine(pool)


def get_storage(db: Session = Depends(get_db)) -> StorageProvider:
    return SQLiteStorageProvider(db)


def get_background_sessions() -> Callable[[], Session]:
    """Where work that outlives its request opens sessions of its own (010 research R6)."""
    return SessionLocal


def get_background_storage(
    sessions: Callable[[], Session] = Depends(get_background_sessions),
) -> StorageOpener:
    @contextmanager
    def open_storage() -> Iterator[StorageProvider]:
        with sessions() as session:
            yield SQLiteStorageProvider(session)

    return open_storage


def get_flashcard_storage(db: Session = Depends(get_db)) -> FlashcardStorageProvider:
    return SQLiteFlashcardStorageProvider(db)


def get_correction_storage(db: Session = Depends(get_db)) -> CorrectionStorageProvider:
    return SQLiteCorrectionStorageProvider(db)


def get_app_settings(storage: StorageProvider = Depends(get_storage)) -> AppSettingsRecord:
    return storage.get_settings()


def _configured_provider(
    app_settings: AppSettingsRecord, settings: Settings
) -> ConfiguredLLMProvider:
    selection = LLMSelection(app_settings.llm_provider, app_settings.llm_model)
    return build_llm_provider(selection, settings, app_settings.llm_effort)


def get_llm(app_settings: AppSettingsRecord = Depends(get_app_settings)) -> LLMProvider:
    return _configured_provider(app_settings, get_settings())


def get_structured_llm(
    app_settings: AppSettingsRecord = Depends(get_app_settings),
) -> StructuredLLMProvider:
    return _configured_provider(app_settings, get_settings())


def get_correction_llm(
    app_settings: AppSettingsRecord = Depends(get_app_settings),
) -> StructuredLLMProvider:
    """The turn abandons a correction after its budget, so the call's own deadline matches it
    and a late process is killed rather than left running."""
    settings = get_settings()
    budget = {"claude_structured_timeout_seconds": settings.correction_timeout_seconds}
    return _configured_provider(app_settings, settings.model_copy(update=budget))


def get_meaning_check_llm(
    app_settings: AppSettingsRecord = Depends(get_app_settings),
) -> StructuredLLMProvider:
    """No randomness, and no call that outlives the time a guided attempt may be checked in."""
    settings = get_settings()
    limit = settings.guided_check_timeout_seconds
    check_only = {
        "structured_temperature": 0.0,
        "ollama_request_timeout_seconds": limit,
        "claude_structured_timeout_seconds": limit,
    }
    return _configured_provider(app_settings, settings.model_copy(update=check_only))


def get_session_provider(
    app_settings: AppSettingsRecord = Depends(get_app_settings),
) -> SessionCapableProvider:
    return _configured_provider(app_settings, get_settings())


def get_availability_checkers() -> Mapping[str, ProviderAvailabilityChecker]:
    return build_availability_checkers(get_settings())


def get_voice_installation() -> VoiceInstallation:
    from app.services.tts.piper import PiperVoiceInstallation

    return PiperVoiceInstallation(get_settings().voice_dir)


def get_speech_for_language(
    app_settings: AppSettingsRecord = Depends(get_app_settings),
    installation: VoiceInstallation = Depends(get_voice_installation),
) -> SpeechForLanguage:
    """The only place a TTS voice becomes a Piper provider (Principle VI)."""
    return SpeechForLanguage(
        resolve_voice=partial(voice_for, voice_choices=app_settings.voice_choices),
        installation=installation,
        build=_build_piper_voice,
        unavailable_message=voice_unavailable_message,
    )


def _build_piper_voice(voice_key: str) -> TTSProvider:
    from app.services.tts.piper import PiperTTSProvider

    return PiperTTSProvider(voice_name=voice_key, voice_dir=get_settings().voice_dir)


_stt_providers: dict[str, "STTProvider"] = {}


def get_stt(app_settings: AppSettingsRecord = Depends(get_app_settings)) -> STTProvider:
    from app.services.stt.whisper import WhisperSTTProvider

    model_size = app_settings.whisper_model
    if model_size not in _stt_providers:
        settings = get_settings()
        _stt_providers[model_size] = WhisperSTTProvider(
            model_size=model_size, device=settings.whisper_device
        )
    return _stt_providers[model_size]


def get_podcast_storage(db: Session = Depends(get_db)) -> PodcastStorage:
    return SQLitePodcastStorage(db)


def get_show_library_storage(db: Session = Depends(get_db)) -> ShowLibraryStorage:
    return SQLiteShowLibraryStorage(db)


def get_series_storage(db: Session = Depends(get_db)) -> SeriesStorage:
    return SQLiteSeriesStorage(db)


def get_message_voices(
    podcasts: PodcastStorage = Depends(get_podcast_storage),
    conversations: StorageProvider = Depends(get_storage),
) -> MessageVoiceLookup:
    """A host line is spoken in its host's voice; the audio router never imports podcasts."""
    return PodcastMessageVoices(podcasts, conversations)


def get_summary_storage(db: Session = Depends(get_db)) -> SummaryStorage:
    return SQLiteSummaryStorage(db)


def get_guided_storage(db: Session = Depends(get_db)) -> GuidedStorage:
    return SQLiteGuidedStorage(db, _utc_now)


def get_guided_practice(
    storage: GuidedStorage = Depends(get_guided_storage),
) -> GuidedPractice:
    return GuidedPractice(storage, _utc_now, discard_withdrawn_speech)


@lru_cache
def get_guided_once_per_key() -> OncePerKey:
    """One per process: two requests for the same goal must meet at the same lock."""
    return OncePerKey()


def get_goal_composer(
    conversations: StorageProvider = Depends(get_storage),
    scenarios: ScenarioProvider = Depends(get_scenario_provider),
    structured_llm: StructuredLLMProvider = Depends(get_structured_llm),
    app_settings: AppSettingsRecord = Depends(get_app_settings),
) -> GoalComposer:
    """Goals come from the provider and the level selected at that moment (Principle VI)."""
    level = ConversationLevel(app_settings.conversation_level)
    return ScenarioGoalComposer(conversations, scenarios, GoalWriter(structured_llm), level)


def get_guided_goals(
    practice: GuidedPractice = Depends(get_guided_practice),
    storage: GuidedStorage = Depends(get_guided_storage),
    composer: GoalComposer = Depends(get_goal_composer),
    once: OncePerKey = Depends(get_guided_once_per_key),
) -> GuidedGoals:
    return GuidedGoals(practice, storage, composer, once)


def get_hint_composer(
    conversations: StorageProvider = Depends(get_storage),
    structured_llm: StructuredLLMProvider = Depends(get_structured_llm),
) -> HintComposer:
    return ConversationHintComposer(conversations, HintWriter(structured_llm))


def get_guided_hints(
    practice: GuidedPractice = Depends(get_guided_practice),
    storage: GuidedStorage = Depends(get_guided_storage),
    composer: HintComposer = Depends(get_hint_composer),
    once: OncePerKey = Depends(get_guided_once_per_key),
) -> GuidedHints:
    return GuidedHints(practice, storage, composer, once)


def get_phrase_speech(
    storage: GuidedStorage = Depends(get_guided_storage),
    speech: SpeechForLanguage = Depends(get_speech_for_language),
) -> PhraseSpeech:
    return PhraseSpeech(storage, speech)


def get_meaning_check(
    structured_llm: StructuredLLMProvider = Depends(get_meaning_check_llm),
) -> MeaningCheck:
    return StructuredMeaningCheck(structured_llm)


def get_guided_attempts(
    practice: GuidedPractice = Depends(get_guided_practice),
    storage: GuidedStorage = Depends(get_guided_storage),
    meaning: MeaningCheck = Depends(get_meaning_check),
) -> GuidedAttempts:
    limit = timedelta(seconds=get_settings().guided_check_timeout_seconds)
    return GuidedAttempts(practice, storage, meaning, CheckTime(_utc_now, limit))


class _PodcastSpeakerNamesAdapter(SpeakerNames):
    """The podcast names, as the summary module asks for them. Neither module imports the other."""

    def __init__(self, names: PodcastSpeakerNames) -> None:
        self._names = names

    def names_for(self, conversation_id: int) -> Mapping[int, str] | None:
        return self._names.names_for(conversation_id)


def get_speaker_names(
    podcasts: PodcastStorage = Depends(get_podcast_storage),
    conversations: StorageProvider = Depends(get_storage),
) -> SpeakerNames:
    return _PodcastSpeakerNamesAdapter(PodcastSpeakerNames(podcasts, conversations))


@lru_cache
def get_turn_locks() -> TurnLocks:
    """One per process: a reply in progress is guarded across every request (research R12)."""
    return TurnLocks()


@lru_cache
def get_recent_surprises() -> RecentSurprises:
    """One per process: Surprise me never repeats one of its last ideas (research R9)."""
    return RecentSurprises()


def get_host_caster(
    installation: VoiceInstallation = Depends(get_voice_installation),
) -> HostCaster:
    return HostCaster(installation, random.Random())


def memory_stores(sessions: Callable[[], Session]) -> StoresFactory:
    """The keeper's storage, over a session of its own that it closes when done."""

    @contextmanager
    def open_stores() -> Iterator[MemoryStores]:
        session = sessions()
        try:
            yield MemoryStores(SQLitePodcastStorage(session), SQLiteSeriesStorage(session))
        finally:
            session.close()

    return open_stores


def get_series_memory_keeper(
    structured_llm: StructuredLLMProvider = Depends(get_structured_llm),
    sessions: Callable[[], Session] = Depends(get_background_sessions),
) -> SeriesMemoryKeeper:
    """Per request, over the provider selected at that moment (Principle VI)."""
    return SeriesMemoryKeeper(structured_llm, memory_stores(sessions))


@lru_cache
def get_memory_catch_ups() -> MemoryCatchUps:
    """One per process, holding no keeper or provider: a catch-up's guard outlives requests."""
    return MemoryCatchUps(ThreadPoolExecutor(max_workers=1))


@lru_cache
def get_spoken_parts() -> SpokenParts:
    """One per process, with one speaking worker, so a line's parts come out in order (R13)."""
    cache_dir = get_settings().tts_cache_dir
    return SpokenParts(ThreadPoolExecutor(max_workers=1), time.monotonic, cache_dir)


def close_spoken_parts() -> None:
    """Stop the speaking worker at shutdown, and forget it, so an app started again in the same
    process (tests, benchmarks) gets a new one."""
    get_spoken_parts().close()
    get_spoken_parts.cache_clear()


def get_subject_check(
    structured_llm: StructuredLLMProvider = Depends(get_structured_llm),
) -> SubjectCheck:
    """Today's subject is judged by the provider selected at that moment (Principle VI)."""
    return SubjectCheck(structured_llm)


def get_subject_suggester(
    structured_llm: StructuredLLMProvider = Depends(get_structured_llm),
) -> SubjectSuggester:
    return SubjectSuggester(structured_llm)


def get_episode_endings(
    catch_ups: MemoryCatchUps = Depends(get_memory_catch_ups),
    podcasts: PodcastStorage = Depends(get_podcast_storage),
    keeper: SeriesMemoryKeeper = Depends(get_series_memory_keeper),
) -> EpisodeEndings:
    """A series episode's sign-off starts its series' catch-up; the turn code never knows."""
    return KeeperEndings(catch_ups, podcasts, keeper)


def get_correction_strategy(
    app_settings: AppSettingsRecord = Depends(get_app_settings),
    structured_llm: StructuredLLMProvider = Depends(get_correction_llm),
    correction_storage: CorrectionStorageProvider = Depends(get_correction_storage),
) -> CorrectionStrategy:
    return build_correction_strategy(
        app_settings.correction_mode,
        evaluator=LlmCorrectionEvaluator(structured_llm),
        storage=correction_storage,
    )
