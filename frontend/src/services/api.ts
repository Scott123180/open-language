import { reportingLostConnection, reportingLostMessage } from './connection'
import { readFrames, type Frame } from './eventStream'

const BASE = '/api'

export interface Scenario {
  id: string
  title: string
  description: string
}

export interface Conversation {
  id: number
  scenario_id: string
  scenario_title: string
  target_language: string
  native_language: string
  target_language_name: string
  native_language_name: string
  status: string
  started_at: string
  ended_at: string | null
  llm_model: string
  custom_prompt: string | null
  /** 012: a guided practice, with goals. Fixed when the conversation starts. */
  is_guided: boolean
}

export interface Message {
  id: number
  conversation_id: number
  role: 'user' | 'assistant'
  content: string
  input_source: 'voice' | 'keyboard' | null
  created_at: string
  tts_audio_path: string | null
}

export interface LearningToolResult {
  result: string
  cached: boolean
}

export interface VocabularyItem {
  id: number
  word: string
  translation: string
  target_language: string
  native_language: string
  source_conversation_id: number | null
  saved_at: string
}

export interface AppSettings {
  llm_provider: string
  llm_model: string
  llm_effort: string
  target_language: string
  native_language: string
  tts_voice: string
  suggestion_count: number
  whisper_model: string
  correction_mode: CorrectionMode
  conversation_level: ConversationLevelId
  summary_language?: SummaryLanguage
  /** 012: speech waits in the message box until it is sent. On unless it says otherwise. */
  review_before_sending?: boolean
  updated_at: string
}

/** A summary opens in the conversation's language or in English, the learner's last choice. */
export type SummaryLanguage = 'conversation' | 'native'

export interface SummaryPoint {
  conversation_language: string
  english: string
}

/** GET /api/conversations/{id}/summary (007 contracts §9). */
export type ConversationSummary =
  | {
      status: 'ready'
      conversation_id: number
      up_to_message_id: number
      conversation_language: string
      conversation_language_name: string
      native_language_name: string
      points: SummaryPoint[]
    }
  | { status: 'too_early'; message: string }

export type CorrectionMode = 'off' | 'gentle' | 'strict'

export type ConversationLevelId = 'beginner' | 'elementary' | 'intermediate' | 'natural'

/** One conversation level as the learner sees it (005 contracts/api.md §1). */
export interface ConversationLevelOption {
  level_id: ConversationLevelId
  label: string
  cefr_label: string
  description: string
}

export interface ModelOption {
  model_id: string
  label: string
}

export interface EffortOption {
  effort_id: string
  label: string
}

export type ProviderUnavailableReason = 'not_installed' | 'not_signed_in' | 'not_on_plan'

/** One catalogue provider and whether it can be used right now (contracts/api.md §1.1). */
export interface LlmProviderOption {
  provider_id: string
  display_name: string
  is_local: boolean
  models: ModelOption[]
  default_model: string
  effort_levels: EffortOption[]
  default_effort: string | null
  // What leaves the machine when this provider is selected; null for a local provider.
  privacy_notice: string | null
  is_available: boolean
  unavailable_reason: ProviderUnavailableReason | null
  unavailable_message: string | null
}

export type FeedbackKind = 'correction' | 'repeat_request'

export interface FeedbackNoteData {
  id: number
  message_id: number
  kind: FeedbackKind
  category: string | null
  error_fragment: string | null
  corrected_text: string | null
  explanation: string
  mode: 'gentle' | 'strict'
  rank: number
  created_at: string
}

export interface ConversationFeedback {
  conversation_id: number
  awaiting_retry: boolean
  awaiting_clarification: boolean
  consecutive_corrected_attempts: number
  feedback: FeedbackNoteData[]
}

export interface VoiceOption {
  key: string
  display_name: string
  gender: string
  locale: string
  quality: string
  speaking_rate: string
  language: string
  is_installed: boolean
}

/** One practice language, the learner's voice for it, and whether that voice can speak. */
export interface PracticeLanguageOption {
  language_id: string
  display_name: string
  is_default: boolean
  default_voice: string
  selected_voice: string
  is_voice_installed: boolean
  voice_unavailable_message: string | null
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...init?.headers },
    ...init,
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.detail ?? `HTTP ${res.status}`)
  }
  return res.json() as Promise<T>
}

export const getCurrentScenario = (): Promise<Scenario> =>
  apiFetch('/scenarios/current')

export const getNextScenario = (excludeId?: string): Promise<Scenario> => {
  const qs = excludeId ? `?exclude_id=${encodeURIComponent(excludeId)}` : ''
  return apiFetch(`/scenarios/next${qs}`)
}

export const createConversation = (scenarioId: string | null, customPrompt?: string): Promise<Conversation> =>
  apiFetch('/conversations', {
    method: 'POST',
    body: JSON.stringify(
      customPrompt ? { custom_prompt: customPrompt } : { scenario_id: scenarioId },
    ),
  })

/** 012: the same scene, practised with goals. */
export const createGuidedConversation = (
  scenarioId: string | null,
  customPrompt?: string
): Promise<Conversation> => {
  const scene = customPrompt ? { custom_prompt: customPrompt } : { scenario_id: scenarioId }
  return apiFetch('/conversations', {
    method: 'POST',
    body: JSON.stringify({ ...scene, is_guided: true }),
  })
}

export const getConversations = (): Promise<Conversation[]> =>
  apiFetch('/conversations')

export const getConversation = (conversationId: number): Promise<Conversation> =>
  apiFetch(`/conversations/${conversationId}`)

export const getConversationSummary = (conversationId: number): Promise<ConversationSummary> =>
  apiFetch(`/conversations/${conversationId}/summary`)

export const getMessages = (conversationId: number): Promise<Message[]> =>
  apiFetch(`/conversations/${conversationId}/messages`)

export const completeConversation = (conversationId: number): Promise<Conversation> =>
  apiFetch(`/conversations/${conversationId}`, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'completed' }),
  })

export interface TranscriptionResult {
  text: string
  detected_language: string | null
  confidence: number | null
  is_low_confidence: boolean
}

export const transcribeAudio = async (blob: Blob, language?: string): Promise<TranscriptionResult> => {
  const form = new FormData()
  form.append('file', blob, 'audio.wav')
  if (language) form.append('language', language)
  const res = await fetch(`${BASE}/audio/transcribe`, { method: 'POST', body: form })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.detail ?? `HTTP ${res.status}`)
  }
  return res.json()
}

/**
 * Ask the backend to get this conversation's session ready before the next turn (FR-S07).
 * Fire-and-forget: the warm-up is invisible, so every failure is ignored and the first real
 * turn reports any problem with its normal message.
 */
export const warmSession = async (conversationId: number): Promise<void> => {
  try {
    await fetch(`${BASE}/chat/${conversationId}/session`, { method: 'POST' })
  } catch {
    // Deliberately silent: see the doc comment above.
  }
}

export const getTtsUrl = (messageId: number): string =>
  `${BASE}/audio/tts/${messageId}`

interface ChatStreamHandlers {
  onToken: (token: string) => void
  onDone: (data: unknown) => void
  onError: (message: string) => void
  onEvent?: (event: string, data: unknown) => void
}

async function readChatStream(res: Response, handlers: ChatStreamHandlers): Promise<void> {
  if (!res.body) return handlers.onError('No response body')
  await readFrames(res.body, (frame) => dispatchChatFrame(frame, handlers))
}

function dispatchChatFrame(frame: Frame, handlers: ChatStreamHandlers): void {
  if (frame.token !== undefined) handlers.onToken(frame.token as string)
  else if (frame.done) handlers.onDone(frame)
  else if (frame.error) handlers.onError(frame.error as string)
  else if (frame.event) handlers.onEvent?.(frame.event as string, frame)
}

/** The server's own words for a refused request, or its status when it gave none. */
async function refusalMessage(res: Response): Promise<string> {
  const status = `HTTP ${res.status}`
  try {
    const { detail } = await res.json()
    return typeof detail === 'string' ? detail : status
  } catch {
    return status
  }
}

export const streamChatOpen = async (
  conversationId: number,
  onToken: (t: string) => void,
  onDone: (data: { message_id: number; full_content: string }) => void,
  onError: (e: string) => void,
): Promise<void> =>
  reportingLostConnection(async () => {
    const res = await fetch(`${BASE}/chat/${conversationId}/open`, { method: 'POST' })
    if (!res.ok) { onError(await refusalMessage(res)); return }
    await readChatStream(res, { onToken, onDone: onDone as (d: unknown) => void, onError })
  }, onError)

export interface FeedbackEventData {
  message_id: number
  awaiting_retry: boolean
  notes: FeedbackNoteData[]
}

export interface ChatMessageRequest {
  conversationId: number
  content: string
  inputSource: 'voice' | 'keyboard'
  transcriptionConfidence?: number
  /** The learner has seen heard words in the box, so they are what was meant (012 FR-008). */
  isReviewed?: boolean
  /** A redo: the learner's latest message, which this one replaces (012 FR-019). */
  replacesMessageId?: number
}

/** What the learner says in one turn, typed or spoken. */
export type LearnerTurn = Omit<ChatMessageRequest, 'conversationId' | 'replacesMessageId'>

export interface ReplyEnd {
  /** Null when a flagged Strict turn gets no reply, or the reply was not stored. */
  message_id: number | null
  /** The message it answers was replaced or followed meanwhile. */
  is_superseded?: boolean
}

export interface ChatMessageHandlers {
  onUserSaved: (messageId: number) => void
  onToken: (token: string) => void
  onDone: (data: ReplyEnd) => void
  onError: (message: string) => void
  /** Called instead of `onError` if the connection is lost before the message is confirmed. */
  onUnconfirmed?: () => void
  onFeedback?: (data: FeedbackEventData) => void
}

/** Streams one turn. A failure before `onUserSaved` means that nothing was saved. */
export const streamChatMessage = (
  message: ChatMessageRequest,
  handlers: ChatMessageHandlers,
): Promise<void> =>
  reportingLostMessage(async (markSaved) => {
    const { onToken, onDone, onError } = handlers
    const res = await postChatMessage(message)
    if (!res.ok) { onError(await refusalMessage(res)); return }
    const finish = (data: unknown) => onDone(data as ReplyEnd)
    const onEvent = (event: string, data: unknown) => {
      if (event === 'user_message_saved') markSaved()
      dispatchChatEvent(event, data, handlers)
    }
    await readChatStream(res, { onToken, onDone: finish, onError, onEvent })
  }, handlers.onError, handlers.onUnconfirmed)

const dispatchChatEvent = (event: string, data: unknown, handlers: ChatMessageHandlers): void => {
  if (event === 'user_message_saved') handlers.onUserSaved((data as { message_id: number }).message_id)
  else if (event === 'feedback') handlers.onFeedback?.(data as FeedbackEventData)
}

const postChatMessage = (message: ChatMessageRequest): Promise<Response> =>
  fetch(`${BASE}/chat/${message.conversationId}/message`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      content: message.content,
      input_source: message.inputSource,
      // Left out of the JSON when undefined; 0.0 is a real confidence and is sent.
      transcription_confidence: message.transcriptionConfidence,
      is_reviewed: message.isReviewed,
      replaces_message_id: message.replacesMessageId,
    }),
  })

export const checkGrammar = (messageId: number, content: string, precedingMessage?: string): Promise<LearningToolResult> =>
  apiFetch('/learning/grammar', {
    method: 'POST',
    body: JSON.stringify({ message_id: messageId, content, preceding_message: precedingMessage ?? null }),
  })

// The server takes each learning aid's languages from the message's conversation (FR-009).
export const translateMessage = (messageId: number, content: string): Promise<LearningToolResult> =>
  apiFetch('/learning/translate', {
    method: 'POST',
    body: JSON.stringify({ message_id: messageId, content }),
  })

export const getAlternativePhrasing = (
  messageId: number,
  content: string,
): Promise<LearningToolResult> =>
  apiFetch('/learning/phrasing', {
    method: 'POST',
    body: JSON.stringify({ message_id: messageId, content }),
  })

export const lookupWord = (
  messageId: number,
  selection: string,
  sentenceContext?: string,
): Promise<LearningToolResult> =>
  apiFetch('/learning/word-lookup', {
    method: 'POST',
    body: JSON.stringify({
      message_id: messageId,
      selection,
      sentence_context: sentenceContext ?? null,
    }),
  })

export const saveVocabularyItem = (
  word: string,
  translation: string,
  sourceConversationId?: number,
): Promise<VocabularyItem> =>
  apiFetch('/vocabulary', {
    method: 'POST',
    body: JSON.stringify({ word, translation, source_conversation_id: sourceConversationId ?? null }),
  })

export const getVocabulary = (): Promise<VocabularyItem[]> =>
  apiFetch('/vocabulary')

export const getSuggestions = (conversationId: number): Promise<{ suggestions: string[] }> =>
  apiFetch(`/chat/${conversationId}/suggestions`, { method: 'POST' })

export const streamHelper = async (
  content: string,
  helperSessionId: string,
  conversationId: number,
  onToken: (t: string) => void,
  onDone: () => void,
  onError: (e: string) => void,
): Promise<void> =>
  reportingLostConnection(async () => {
    const res = await fetch(`${BASE}/chat/helper`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: content,
        helper_session_id: helperSessionId,
        conversation_id: conversationId,
      }),
    })
    if (!res.ok) { onError(`HTTP ${res.status}`); return }
    await readChatStream(res, { onToken, onDone: () => onDone(), onError })
  }, onError)

export const getSettings = (): Promise<AppSettings> =>
  apiFetch('/settings')

export const getConversationLevels = (): Promise<ConversationLevelOption[]> =>
  apiFetch('/settings/conversation-levels')

export const getPracticeLanguages = (): Promise<PracticeLanguageOption[]> =>
  apiFetch('/settings/practice-languages')

export const updateSettings = (updates: Partial<AppSettings>): Promise<AppSettings> =>
  apiFetch('/settings', { method: 'PUT', body: JSON.stringify(updates) })

export const getLlmProviders = (): Promise<LlmProviderOption[]> =>
  apiFetch('/settings/llm-providers')

export const getVoices = (): Promise<VoiceOption[]> =>
  apiFetch('/settings/voices')

export const getConversationFeedback = (conversationId: number): Promise<ConversationFeedback> =>
  apiFetch(`/corrections/conversations/${conversationId}`)
