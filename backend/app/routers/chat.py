import asyncio
import logging
import re
from collections.abc import AsyncIterator, Callable
from contextlib import aclosing
from dataclasses import dataclass
from functools import partial

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.conversation_levels import (
    ConversationLevel,
    with_learner_text_rules,
    with_partner_speech_rules,
)
from app.conversation_turns import (
    Corrections,
    EngineTurn,
    LearnerMessageRequest,
    SavedReply,
    TurnLocks,
    TurnResponse,
    discard_speech,
    plan_learner_turn,
    relay_engine_reply,
    relay_live_reply,
    save_learner_message,
    schedule_speech,
    sse,
    start_warming,
)
from app.corrections.services.storage import CorrectionStorageProvider
from app.corrections.services.strategies import CorrectionStrategy
from app.practice_languages import ConversationLanguages
from app.prompts.templates import (
    build_helper_system_prompt,
    build_open_chat_user_prompt,
    build_roleplay_system_prompt,
    build_suggestion_prompt,
)
from app.services.conversation import (
    ConversationEngine,
    SavedTurn,
    SessionCapableProvider,
    SessionKey,
    SessionKind,
    TurnRequest,
)
from app.services.factory import (
    get_app_settings,
    get_conversation_engine,
    get_correction_storage,
    get_correction_strategy,
    get_helper_sessions,
    get_llm,
    get_scenario_provider,
    get_session_provider,
    get_speech_for_language,
    get_storage,
    get_turn_locks,
)
from app.services.helper_sessions import HelperSessionStore, HelperTurn
from app.services.llm.base import ChatMessage, LLMProvider
from app.services.scenario.base import ScenarioProvider
from app.services.scenario.context import resolve_scenario_context
from app.services.storage.base import (
    AppSettingsRecord,
    ConversationEndedError,
    ConversationRecord,
    MessageRecord,
    NotLatestMessageError,
    StorageProvider,
)
from app.services.tts.selection import SpeechForLanguage

logger = logging.getLogger(__name__)

router = APIRouter(tags=["chat"])

SSE_MEDIA_TYPE = "text/event-stream"
CONVERSATION_NOT_FOUND = "Conversation not found"
CONVERSATION_ENDED = "This conversation has ended."
CONVERSATION_ALREADY_STARTED = "This conversation has already started."
NOT_GUIDED = "This is not a guided conversation."
GUIDED_TAKES_ATTEMPTS = "Guided practice takes attempts, not messages."
NOTHING_TO_ANSWER = "There is no message to answer."
REPLY_IN_PROGRESS = "A reply is still on its way. Wait for it to finish."
COMPLETED_STATUS = "completed"
USER_ROLE = "user"
ASSISTANT_ROLE = "assistant"
SESSION_WARMING = "warming"
SESSION_LIVE = "live"
ROLEPLAY_TURN_PREFIX = "m"
HELPER_TURN_PREFIX = "h"
_LIST_MARKER = re.compile(r"^[\d\.\-\s]+")

ReplyRelay = Callable[[EngineTurn], AsyncIterator[str]]


class ChatMessageRequest(LearnerMessageRequest):
    replaces_message_id: int | None = None
    """Set for a redo: the learner's latest message, which this one takes the place of."""


def _require_conversation(storage: StorageProvider, conversation_id: int) -> ConversationRecord:
    conversation = storage.get_conversation(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail=CONVERSATION_NOT_FOUND)
    return conversation


def _level_of(app_settings: AppSettingsRecord) -> ConversationLevel:
    """The stored level. A corrupt value raises rather than being guessed (data-model §5)."""
    return ConversationLevel(app_settings.conversation_level)


def _languages_of(conversation: ConversationRecord) -> ConversationLanguages:
    """Prompts name the conversation's languages ("German"), never their codes (research R2)."""
    return ConversationLanguages.of(conversation.target_language, conversation.native_language)


def _roleplay_key(conversation_id: int) -> SessionKey:
    return SessionKey(SessionKind.ROLEPLAY, str(conversation_id))


def _standing_roleplay_prompt(
    conversation: ConversationRecord, provider: ScenarioProvider, level: ConversationLevel
) -> str:
    """The system prompt that holds for the whole conversation, with the level's rules last."""
    scenario_description, character_description = resolve_scenario_context(conversation, provider)
    languages = _languages_of(conversation)
    roleplay_prompt = build_roleplay_system_prompt(
        scenario_title=conversation.scenario_title,
        scenario_description=scenario_description,
        character_description=character_description,
        target_language=languages.target_name,
        native_language=languages.native_name,
    )
    return with_partner_speech_rules(roleplay_prompt, level)


def _saved_turns(messages: list[MessageRecord]) -> tuple[SavedTurn, ...]:
    return tuple(SavedTurn(f"{ROLEPLAY_TURN_PREFIX}{m.id}", m.role, m.content) for m in messages)


@dataclass(frozen=True)
class _RoleplayContext:
    """One roleplay conversation and everything a turn of it needs."""

    conversation: ConversationRecord
    standing_prompt: str
    storage: StorageProvider
    speech: SpeechForLanguage
    engine: ConversationEngine
    provider: SessionCapableProvider

    def turn(
        self, history: tuple[SavedTurn, ...], guidance: str | None, opening: str | None
    ) -> EngineTurn:
        key = _roleplay_key(self.conversation.id)
        request = TurnRequest(key, self.standing_prompt, history, guidance, opening)
        return EngineTurn(self.engine, self.provider, request)

    def reply_turn(self, history: list[MessageRecord], guidance: str | None) -> EngineTurn:
        """The full saved history, so a Strict-paused message and its retry are both pending."""
        return self.turn(_saved_turns(history), guidance, opening=None)

    def persist(self, content: str) -> SavedReply:
        message = self.storage.save_message(
            conversation_id=self.conversation.id, role=ASSISTANT_ROLE, content=content
        )
        return self._saved_reply(message)

    def persist_opening(self, content: str) -> SavedReply | None:
        """None if the learner has spoken or the chat has ended while it was being made."""
        message = self.storage.save_opening(self.conversation.id, content)
        return None if message is None else self._saved_reply(message)

    def persist_reply_to(self, message_id: int, content: str) -> SavedReply | None:
        """None if that message is no longer the last, so its reply has no place any more."""
        message = self.storage.save_reply_to(message_id, content)
        return None if message is None else self._saved_reply(message)

    def _saved_reply(self, message: MessageRecord) -> SavedReply:
        self._speak(message)
        return SavedReply(
            f"{ROLEPLAY_TURN_PREFIX}{message.id}", {"done": True, "message_id": message.id}
        )

    def _speak(self, message: MessageRecord) -> None:
        """Read the reply aloud in the conversation's language, or skip it and say why once."""
        language = self.conversation.target_language
        if not self.speech.is_available(language):
            name = _languages_of(self.conversation).target_name
            logger.warning("The %s voice isn't installed; the reply is not read aloud", name)
            return
        provider = self.speech.provider_for(language)
        schedule_speech(
            asyncio.get_running_loop(), self.storage, provider, message.id, message.content
        )


def _roleplay_context(
    conversation_id: int,
    storage: StorageProvider = Depends(get_storage),
    speech: SpeechForLanguage = Depends(get_speech_for_language),
    scenarios: ScenarioProvider = Depends(get_scenario_provider),
    engine: ConversationEngine = Depends(get_conversation_engine),
    provider: SessionCapableProvider = Depends(get_session_provider),
    app_settings: AppSettingsRecord = Depends(get_app_settings),
) -> _RoleplayContext:
    conversation = _require_conversation(storage, conversation_id)
    standing_prompt = _standing_roleplay_prompt(conversation, scenarios, _level_of(app_settings))
    return _RoleplayContext(conversation, standing_prompt, storage, speech, engine, provider)


@router.post("/chat/{conversation_id}/open")
async def open_chat(context: _RoleplayContext = Depends(_roleplay_context)):
    if context.conversation.is_guided and context.conversation.status == COMPLETED_STATUS:
        raise HTTPException(status_code=409, detail=CONVERSATION_ENDED)
    history = _saved_turns(context.storage.get_messages(context.conversation.id))
    if any(turn.role == USER_ROLE for turn in history):
        raise HTTPException(status_code=409, detail=CONVERSATION_ALREADY_STARTED)
    instruction = build_open_chat_user_prompt(_languages_of(context.conversation).target_name)
    turn = context.turn(history, guidance=None, opening=instruction)
    if context.conversation.is_guided:
        frames = relay_live_reply(turn, context.persist_opening)
    else:
        frames = relay_engine_reply(turn, context.persist)
    return StreamingResponse(frames, media_type=SSE_MEDIA_TYPE)


@router.post("/chat/{conversation_id}/session", status_code=202)
async def warm_session(
    conversation_id: int,
    storage: StorageProvider = Depends(get_storage),
    scenarios: ScenarioProvider = Depends(get_scenario_provider),
    engine: ConversationEngine = Depends(get_conversation_engine),
    provider: SessionCapableProvider = Depends(get_session_provider),
    app_settings: AppSettingsRecord = Depends(get_app_settings),
):
    """Start building the conversation's session in the background (FR-S07)."""
    conversation = _require_conversation(storage, conversation_id)
    if conversation.status == COMPLETED_STATUS:
        raise HTTPException(status_code=409, detail=CONVERSATION_ENDED)
    key = _roleplay_key(conversation_id)
    if engine.is_live(key):
        return {"status": SESSION_LIVE}
    # The same prompt a turn would build, so the warmed session's fingerprint matches (R8).
    standing_prompt = _standing_roleplay_prompt(conversation, scenarios, _level_of(app_settings))
    history = _saved_turns(storage.get_messages(conversation_id))
    start_warming(engine, provider, key, standing_prompt, history)
    return {"status": SESSION_WARMING}


def _corrections(
    strategy: CorrectionStrategy = Depends(get_correction_strategy),
    storage: CorrectionStorageProvider = Depends(get_correction_storage),
) -> Corrections:
    return Corrections(strategy, storage)


@router.post("/chat/{conversation_id}/message")
async def send_message(
    req: ChatMessageRequest,
    context: _RoleplayContext = Depends(_roleplay_context),
    corrections: Corrections = Depends(_corrections),
    locks: TurnLocks = Depends(get_turn_locks),
):
    if context.conversation.is_guided:
        raise HTTPException(status_code=409, detail=GUIDED_TAKES_ATTEMPTS)
    make_frames = partial(_stored_message_events, context, req, corrections)
    return _held_answer(locks, context.conversation.id, make_frames)


@router.post("/chat/{conversation_id}/reply")
async def reply_to_attempt(
    context: _RoleplayContext = Depends(_roleplay_context),
    locks: TurnLocks = Depends(get_turn_locks),
):
    """The partner's answer to what joined a guided conversation, also after a failed one."""
    if not context.conversation.is_guided:
        raise HTTPException(status_code=409, detail=NOT_GUIDED)
    if context.conversation.status == COMPLETED_STATUS:
        raise HTTPException(status_code=409, detail=CONVERSATION_ENDED)
    return _held_answer(locks, context.conversation.id, partial(_reply_events, context))


def _reply_events(context: _RoleplayContext) -> AsyncIterator[str]:
    """No guidance goes with it: corrections and goals stay out of the dialogue (FR-056, FR-070)."""
    history = context.storage.get_messages(context.conversation.id)
    if not history or history[-1].role != USER_ROLE:
        raise HTTPException(status_code=409, detail=NOTHING_TO_ANSWER)
    persist = partial(context.persist_reply_to, history[-1].id)
    return relay_live_reply(context.reply_turn(history, guidance=None), persist)


def _held_answer(
    locks: TurnLocks, conversation_id: int, make_frames: Callable[[], AsyncIterator[str]]
) -> TurnResponse:
    """Stream the answer with the conversation's lock held, or refuse if one is on its way."""
    held = locks.try_acquire(conversation_id)
    if held is None:
        raise HTTPException(status_code=409, detail=REPLY_IN_PROGRESS)
    try:
        frames = make_frames()
    except Exception:
        held.release()
        raise
    return TurnResponse(held, frames)


def _stored_message_events(
    context: _RoleplayContext, req: ChatMessageRequest, corrections: Corrections
) -> AsyncIterator[str]:
    """Store the message before the answer begins, so that a refusal can still be a 409."""
    if req.replaces_message_id is None:
        message = save_learner_message(context.storage, context.conversation.id, req)
        corrections.remember_pause_before(message)
        relay = partial(relay_engine_reply, persist=context.persist)
    else:
        message = _replace_exchange(context, req, corrections)
        persist = partial(context.persist_reply_to, message.id)
        relay = partial(relay_live_reply, persist=persist)
    return _message_events(context, message, corrections, relay)


def _replace_exchange(
    context: _RoleplayContext, req: ChatMessageRequest, corrections: Corrections
) -> MessageRecord:
    """The new version, stored in place of the old exchange and all that came from it."""
    conversation_id, replaced_id = context.conversation.id, req.replaces_message_id
    restore_pause = partial(corrections.storage.restore_pause_before, conversation_id, replaced_id)
    try:
        replaced = context.storage.replace_latest_exchange(
            conversation_id, replaced_id, req.as_draft(), alongside=restore_pause
        )
    except (ConversationEndedError, NotLatestMessageError) as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    for message_id in replaced.withdrawn_message_ids:
        _discard_speech_or_log(message_id)
    return replaced.message


def _discard_speech_or_log(message_id: int) -> None:
    """The exchange is already gone, so a file that stays must not look like a failed redo."""
    try:
        discard_speech(message_id)
    except OSError as exc:
        logger.warning("Could not delete the speech of message %s: %s", message_id, exc)


async def _message_events(
    context: _RoleplayContext,
    learner_message: MessageRecord,
    corrections: Corrections,
    relay: ReplyRelay,
) -> AsyncIterator[str]:
    conversation = context.conversation
    yield sse({"event": "user_message_saved", "message_id": learner_message.id})
    history = context.storage.get_messages(conversation.id)
    plan = await plan_learner_turn(corrections, conversation, learner_message, history[:-1])
    feedback = corrections.feedback_frame(conversation.id, learner_message.id, plan)
    if feedback:
        yield feedback
    if not plan.generate_reply:
        yield sse({"done": True, "message_id": None})
        return
    turn = context.reply_turn(history, plan.reply_prompt_suffix)
    async with aclosing(relay(turn)) as frames:
        async for frame in frames:
            yield frame


@router.post("/chat/{conversation_id}/suggestions")
async def get_suggestions(
    conversation_id: int,
    storage: StorageProvider = Depends(get_storage),
    llm: LLMProvider = Depends(get_llm),
    app_settings: AppSettingsRecord = Depends(get_app_settings),
):
    conversation = _require_conversation(storage, conversation_id)
    messages = storage.get_messages(conversation_id)
    prompt = _suggestion_prompt(conversation, messages, app_settings)
    full_response = await asyncio.get_running_loop().run_in_executor(
        None, llm.chat, [ChatMessage(role=USER_ROLE, content=prompt)]
    )
    count = app_settings.suggestion_count
    return {"suggestions": _parse_numbered_suggestions(full_response, count)}


def _suggestion_prompt(
    conversation: ConversationRecord, messages: list[MessageRecord], app_settings: AppSettingsRecord
) -> str:
    """Today's suggestion prompt, with the level's learner-text rules last (FR-017)."""
    history_text = "\n".join(f"{m.role}: {m.content}" for m in messages)
    prompt = build_suggestion_prompt(
        history_text, _languages_of(conversation).target_name, app_settings.suggestion_count
    )
    return with_learner_text_rules(prompt, _level_of(app_settings))


def _parse_numbered_suggestions(text: str, count: int) -> list[str]:
    """Numbered or bulleted lines, markers stripped; the whole text if there are none."""
    lines = (line.strip() for line in text.strip().split("\n"))
    listed = [line for line in lines if line[:1].isdigit() or line.startswith("-")]
    stripped = (_LIST_MARKER.sub("", line).strip() for line in listed)
    suggestions = [suggestion for suggestion in stripped if suggestion]
    return (suggestions or [text.strip()])[:count]


class HelperRequest(BaseModel):
    message: str
    helper_session_id: str
    conversation_id: int


@router.post("/chat/helper")
async def chat_helper(
    req: HelperRequest,
    storage: StorageProvider = Depends(get_storage),
    helper_sessions: HelperSessionStore = Depends(get_helper_sessions),
    engine: ConversationEngine = Depends(get_conversation_engine),
    provider: SessionCapableProvider = Depends(get_session_provider),
    app_settings: AppSettingsRecord = Depends(get_app_settings),
):
    languages = _languages_of(_require_conversation(storage, req.conversation_id))
    stored = helper_sessions.get_history(req.helper_session_id)
    request = _helper_turn_request(req, stored, languages, _level_of(app_settings))
    answer = _HelperAnswer(helper_sessions, req, answer_index=len(stored) + 1)
    turn = EngineTurn(engine, provider, request)
    return StreamingResponse(relay_engine_reply(turn, answer.persist), media_type=SSE_MEDIA_TYPE)


def _helper_turn_request(
    req: HelperRequest,
    stored: list[HelperTurn],
    languages: ConversationLanguages,
    level: ConversationLevel,
) -> TurnRequest:
    """The helper's turn. Only its target-language phrase follows the level (research R6)."""
    helper_prompt = build_helper_system_prompt(languages.target_name, languages.native_name)
    question = SavedTurn(f"{HELPER_TURN_PREFIX}{len(stored)}", USER_ROLE, req.message)
    return TurnRequest(
        key=SessionKey(SessionKind.HELPER, req.helper_session_id),
        standing_prompt=with_learner_text_rules(helper_prompt, level),
        history=(*_helper_turns(stored), question),
        guidance=None,
        opening_instruction=None,
    )


def _helper_turns(stored: list[HelperTurn]) -> tuple[SavedTurn, ...]:
    """Helper threads aren't in the database, so their turns get positional ids (R-15)."""
    return tuple(
        SavedTurn(f"{HELPER_TURN_PREFIX}{index}", turn.role, turn.content)
        for index, turn in enumerate(stored)
    )


@dataclass(frozen=True)
class _HelperAnswer:
    """Stores the answer to one helper question at its position in the thread."""

    helper_sessions: HelperSessionStore
    req: HelperRequest
    answer_index: int

    def persist(self, answer: str) -> SavedReply:
        self.helper_sessions.append_exchange(
            session_id=self.req.helper_session_id,
            user_message=self.req.message,
            assistant_message=answer,
        )
        return SavedReply(f"{HELPER_TURN_PREFIX}{self.answer_index}", {"done": True})
