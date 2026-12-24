from dataclasses import dataclass
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from app.practice_languages import ConversationLanguages
from app.prompts.templates import build_custom_title_prompt
from app.services.conversation import ConversationEngine, SessionKey, SessionKind
from app.services.factory import (
    get_app_settings,
    get_conversation_engine,
    get_llm,
    get_scenario_provider,
    get_storage,
)
from app.services.llm.base import ChatMessage, LLMError, LLMProvider
from app.services.scenario.base import ScenarioProvider
from app.services.storage.base import (
    AppSettingsRecord,
    ConversationRecord,
    MessageRecord,
    StorageProvider,
)

router = APIRouter(tags=["conversations"])

CUSTOM_SCENARIO_ID = "custom"


class CreateConversationRequest(BaseModel):
    scenario_id: str | None = None
    custom_prompt: str | None = None
    is_guided: bool = False


class ConversationResponse(BaseModel):
    id: int
    scenario_id: str
    scenario_title: str
    target_language: str
    native_language: str
    target_language_name: str
    native_language_name: str
    status: str
    started_at: datetime
    ended_at: datetime | None
    llm_model: str
    custom_prompt: str | None
    is_guided: bool


class MessageResponse(BaseModel):
    id: int
    conversation_id: int
    role: str
    content: str
    input_source: str | None
    created_at: datetime
    tts_audio_path: str | None


class PatchConversationRequest(BaseModel):
    status: str


def _generate_custom_scenario_title(llm: LLMProvider, custom_prompt: str) -> str:
    try:
        title = llm.chat(
            [ChatMessage(role="user", content=build_custom_title_prompt(custom_prompt))]
        )
        return f"Custom Scenario: {title.strip()}"
    except LLMError:
        return "Custom Scenario"


def _conv_response(r: ConversationRecord) -> ConversationResponse:
    languages = ConversationLanguages.of(r.target_language, r.native_language)
    return ConversationResponse(
        id=r.id,
        scenario_id=r.scenario_id,
        scenario_title=r.scenario_title,
        target_language=r.target_language,
        native_language=r.native_language,
        target_language_name=languages.target_name,
        native_language_name=languages.native_name,
        status=r.status,
        started_at=r.started_at,
        ended_at=r.ended_at,
        llm_model=r.llm_model,
        custom_prompt=r.custom_prompt,
        is_guided=r.is_guided,
    )


def _msg_response(r: MessageRecord) -> MessageResponse:
    return MessageResponse(
        id=r.id,
        conversation_id=r.conversation_id,
        role=r.role,
        content=r.content,
        input_source=r.input_source,
        created_at=r.created_at,
        tts_audio_path=r.tts_audio_path,
    )


@dataclass(frozen=True)
class _ChosenScenario:
    id: str
    title: str
    custom_prompt: str | None = None


def _chosen_scenario(
    req: CreateConversationRequest, provider: ScenarioProvider, llm: LLMProvider
) -> _ChosenScenario:
    """The learner's own scenario if they wrote one, or else the ready-made one they picked."""
    custom_prompt = (req.custom_prompt or "").strip()
    if custom_prompt:
        title = _generate_custom_scenario_title(llm, custom_prompt)
        return _ChosenScenario(CUSTOM_SCENARIO_ID, title, custom_prompt)
    if not req.scenario_id:
        raise HTTPException(
            status_code=400, detail="Either scenario_id or custom_prompt is required"
        )
    scenario = next((s for s in provider.get_all() if s.id == req.scenario_id), None)
    if scenario is None:
        raise HTTPException(status_code=404, detail="Scenario not found")
    return _ChosenScenario(scenario.id, scenario.title)


@router.post(
    "/conversations", response_model=ConversationResponse, status_code=status.HTTP_201_CREATED
)
def create_conversation(
    req: CreateConversationRequest,
    provider: ScenarioProvider = Depends(get_scenario_provider),
    storage: StorageProvider = Depends(get_storage),
    app_settings: AppSettingsRecord = Depends(get_app_settings),
    llm: LLMProvider = Depends(get_llm),
):
    scenario = _chosen_scenario(req, provider, llm)
    record = storage.create_conversation(
        scenario_id=scenario.id,
        scenario_title=scenario.title,
        target_language=app_settings.target_language,
        native_language=app_settings.native_language,
        llm_model=app_settings.llm_model,
        custom_prompt=scenario.custom_prompt,
        is_guided=req.is_guided,
    )
    return _conv_response(record)


@router.get("/conversations", response_model=list[ConversationResponse])
def list_conversations(storage: StorageProvider = Depends(get_storage)):
    return [_conv_response(r) for r in storage.list_conversations()]


@router.get("/conversations/{conversation_id}", response_model=ConversationResponse)
def get_conversation(
    conversation_id: int,
    storage: StorageProvider = Depends(get_storage),
):
    conv = storage.get_conversation(conversation_id)
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return _conv_response(conv)


@router.get("/conversations/{conversation_id}/messages", response_model=list[MessageResponse])
def get_conversation_messages(
    conversation_id: int,
    storage: StorageProvider = Depends(get_storage),
):
    conv = storage.get_conversation(conversation_id)
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return [_msg_response(m) for m in storage.get_messages(conversation_id)]


@router.patch("/conversations/{conversation_id}", response_model=ConversationResponse)
def patch_conversation(
    conversation_id: int,
    req: PatchConversationRequest,
    storage: StorageProvider = Depends(get_storage),
    engine: ConversationEngine = Depends(get_conversation_engine),
):
    conv = storage.get_conversation(conversation_id)
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    if req.status == "completed":
        completed = storage.complete_conversation(conversation_id)
        engine.end(SessionKey(SessionKind.ROLEPLAY, str(conversation_id)))  # FR-S12
        return _conv_response(completed)
    raise HTTPException(status_code=400, detail=f"Unknown status: {req.status}")
