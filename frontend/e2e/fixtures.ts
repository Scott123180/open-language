import type { Page, Route } from '@playwright/test'

// ── Mock data ─────────────────────────────────────────────────────────────────

export const mockScenario = {
  id: 'scenario-1',
  title: 'Coffee Shop',
  description: 'Practice ordering coffee in a busy Spanish cafe.',
}

export const mockScenario2 = {
  id: 'scenario-2',
  title: 'Hotel Check-in',
  description: 'Check into a hotel and ask about amenities.',
}

export const mockConversation = {
  id: 1,
  scenario_id: 'scenario-1',
  scenario_title: 'Coffee Shop',
  target_language: 'es',
  native_language: 'en',
  target_language_name: 'Spanish',
  native_language_name: 'English',
  status: 'active',
  started_at: '2026-03-20T10:00:00Z',
  ended_at: null,
  llm_model: 'llama3.1',
  custom_prompt: null,
  is_guided: false,
}

export const mockConversationCompleted = {
  ...mockConversation,
  id: 2,
  scenario_title: 'Hotel Check-in',
  status: 'completed',
  ended_at: '2026-03-20T10:30:00Z',
}

export const mockSettings = {
  llm_provider: 'ollama',
  llm_model: 'llama3.1',
  llm_effort: 'low',
  target_language: 'es',
  native_language: 'en',
  tts_voice: 'es_ES-davefx-medium',
  suggestion_count: 3,
  whisper_model: 'base',
  correction_mode: 'off',
  conversation_level: 'natural',
  review_before_sending: true,
  updated_at: '2026-03-20T10:00:00Z',
}

/** The level catalogue as `GET /api/settings/conversation-levels` serves it (005 contract §1). */
export const mockConversationLevels = [
  {
    level_id: 'beginner',
    label: 'Beginner',
    cefr_label: 'A1',
    description: 'Very short, simple sentences — like talking with a young child.',
  },
  {
    level_id: 'elementary',
    label: 'Elementary',
    cefr_label: 'A2',
    description: 'Short, clear sentences with everyday words — like talking with a patient friend.',
  },
  {
    level_id: 'intermediate',
    label: 'Intermediate',
    cefr_label: 'B1',
    description: 'Connected, everyday speech from a clear, considerate adult — no rare words.',
  },
  {
    level_id: 'natural',
    label: 'Natural',
    cefr_label: 'No limit',
    description: 'Ordinary everyday native speech, with no limits.',
  },
]

/** A guided practice (012). */
export const mockGuidedConversation = { ...mockConversation, id: 4, is_guided: true }

/** A German conversation, for checks that follow the conversation's language, not the setting. */
export const mockGermanConversation = {
  ...mockConversation,
  id: 3,
  scenario_title: 'Coffee Shop',
  target_language: 'de',
  target_language_name: 'German',
}

export const GERMAN_VOICE_UNAVAILABLE_MESSAGE =
  "The German voice isn't installed, so German can't be read aloud. Run ./run.sh --setup to download it. You can keep practising in text."

const SPANISH_LANGUAGE = {
  language_id: 'es',
  display_name: 'Spanish',
  is_default: true,
  default_voice: 'es_ES-davefx-medium',
  selected_voice: 'es_ES-davefx-medium',
  is_voice_installed: true,
  voice_unavailable_message: null as string | null,
}

const GERMAN_LANGUAGE = {
  language_id: 'de',
  display_name: 'German',
  is_default: false,
  default_voice: 'de_DE-thorsten-medium',
  selected_voice: 'de_DE-thorsten-medium',
  is_voice_installed: true,
  voice_unavailable_message: null as string | null,
}

/** The practice-language catalogue with both voices installed (006 contracts §1). */
export const mockPracticeLanguages = [SPANISH_LANGUAGE, GERMAN_LANGUAGE]

const ITALIAN_LANGUAGE = {
  language_id: 'it',
  display_name: 'Italian',
  is_default: false,
  default_voice: 'it_IT-paola-medium',
  selected_voice: 'it_IT-paola-medium',
  is_voice_installed: true,
  voice_unavailable_message: null as string | null,
}

/** The catalogue after the language kit added Italian by data alone (008). */
export const mockPracticeLanguagesWithItalian = [SPANISH_LANGUAGE, GERMAN_LANGUAGE, ITALIAN_LANGUAGE]

/** The catalogue when the German voice has not been downloaded. */
export const mockPracticeLanguagesGermanVoiceMissing = [
  SPANISH_LANGUAGE,
  {
    ...GERMAN_LANGUAGE,
    is_voice_installed: false,
    voice_unavailable_message: GERMAN_VOICE_UNAVAILABLE_MESSAGE as string | null,
  },
]

export async function mockPracticeLanguagesApi(
  page: Page,
  languages: unknown[] = mockPracticeLanguages,
) {
  await page.route('/api/settings/practice-languages', (route) =>
    route.fulfill({ json: languages }),
  )
}

export async function mockConversationLevelsApi(page: Page) {
  await page.route('/api/settings/conversation-levels', (route) =>
    route.fulfill({ json: mockConversationLevels }),
  )
}

const OLLAMA_PROVIDER = {
  provider_id: 'ollama',
  display_name: 'Ollama (local)',
  is_local: true,
  models: [
    { model_id: 'llama3.1:8b', label: 'llama3.1:8b' },
    { model_id: 'llama3.2', label: 'llama3.2' },
    { model_id: 'mistral', label: 'mistral' },
  ],
  default_model: 'llama3.1:8b',
  effort_levels: [] as { effort_id: string; label: string }[],
  default_effort: null as string | null,
  privacy_notice: null as string | null,
  is_available: true,
  unavailable_reason: null as string | null,
  unavailable_message: null as string | null,
}

const CLAUDE_PRIVACY_NOTICE =
  "Your conversation text is sent to Anthropic under your Claude account and counts toward your Claude plan's usage. Your voice recordings and audio stay on your computer."

const CLAUDE_PROVIDER = {
  provider_id: 'claude',
  display_name: 'Claude (via Claude Code)',
  is_local: false,
  models: [
    { model_id: 'sonnet', label: 'Claude Sonnet' },
    { model_id: 'haiku', label: 'Claude Haiku (fastest)' },
    { model_id: 'opus', label: 'Claude Opus (most capable, uses more of your plan)' },
  ],
  default_model: 'sonnet',
  effort_levels: [
    { effort_id: 'low', label: 'Low — fastest replies' },
    { effort_id: 'medium', label: 'Medium' },
    { effort_id: 'high', label: 'High — deeper, slower replies' },
  ],
  default_effort: 'low' as string | null,
  privacy_notice: CLAUDE_PRIVACY_NOTICE as string | null,
  is_available: true,
  unavailable_reason: null as string | null,
  unavailable_message: null as string | null,
}

/** The provider catalogue with Claude signed in and ready (contracts/api.md §1.1). */
export const mockLlmProvidersAvailable = [OLLAMA_PROVIDER, CLAUDE_PROVIDER]

export type ClaudeUnavailableReason = 'not_installed' | 'not_signed_in' | 'not_on_plan'

export const CLAUDE_UNAVAILABLE_MESSAGES: Record<ClaudeUnavailableReason, string> = {
  not_installed: 'Install Claude Code to use Claude.',
  not_signed_in: 'Sign in to Claude Code (run `claude` in a terminal) to use Claude.',
  not_on_plan:
    'Claude Code is signed in with an API key. Sign in with your Claude plan to use it here.',
}

/** The provider catalogue with Claude unavailable for `reason`. */
export function mockLlmProvidersClaudeUnavailable(reason: ClaudeUnavailableReason) {
  return [
    OLLAMA_PROVIDER,
    {
      ...CLAUDE_PROVIDER,
      is_available: false,
      unavailable_reason: reason,
      unavailable_message: CLAUDE_UNAVAILABLE_MESSAGES[reason],
    },
  ]
}

/** Serve the provider catalogue; defaults to Claude available. */
export async function mockLlmProviders(
  page: Page,
  providers: unknown[] = mockLlmProvidersAvailable,
) {
  await page.route('/api/settings/llm-providers', (route) => route.fulfill({ json: providers }))
}

export const mockFeedbackNote = {
  id: 7,
  message_id: 10,
  kind: 'correction',
  category: 'conjugation',
  error_fragment: 'Yo tener',
  corrected_text: 'Yo tengo veinte años',
  explanation: '"Tener" needs to be conjugated: with "yo" it becomes "tengo".',
  mode: 'strict',
  rank: 0,
  created_at: '2026-03-20T10:04:11Z',
}

export const mockRepeatRequestNote = {
  ...mockFeedbackNote,
  id: 8,
  kind: 'repeat_request',
  category: null,
  error_fragment: null,
  corrected_text: null,
  explanation: "I didn't quite catch that — could you say it again?",
}

export const emptyConversationFeedback = {
  conversation_id: 1,
  awaiting_retry: false,
  awaiting_clarification: false,
  consecutive_corrected_attempts: 0,
  feedback: [],
}

export const mockVoices = [
  { key: 'es_ES-davefx-medium', display_name: 'David (Spain)', gender: 'male', locale: 'es_ES', quality: 'medium', speaking_rate: 'natural', language: 'es', is_installed: true },
  { key: 'es_AR-daniela-high', display_name: 'Daniela (Argentina)', gender: 'female', locale: 'es_AR', quality: 'high', speaking_rate: 'fast', language: 'es', is_installed: true },
  { key: 'de_DE-thorsten-medium', display_name: 'Thorsten (Germany)', gender: 'male', locale: 'de_DE', quality: 'medium', speaking_rate: 'natural', language: 'de', is_installed: true },
  { key: 'de_DE-kerstin-low', display_name: 'Kerstin (Germany)', gender: 'female', locale: 'de_DE', quality: 'low', speaking_rate: 'natural', language: 'de', is_installed: true },
]

/** Every voice once Italian is catalogued (008). */
export const mockVoicesWithItalian = [
  ...mockVoices,
  { key: 'it_IT-paola-medium', display_name: 'Paola (Italy)', gender: 'female', locale: 'it_IT', quality: 'medium', speaking_rate: 'natural', language: 'it', is_installed: true },
  { key: 'it_IT-riccardo-x_low', display_name: 'Riccardo (Italy)', gender: 'male', locale: 'it_IT', quality: 'x_low', speaking_rate: 'natural', language: 'it', is_installed: true },
]

export const mockMessages = [
  {
    id: 1,
    conversation_id: 1,
    role: 'assistant',
    content: '¡Hola! ¿En qué puedo ayudarte hoy?',
    input_source: null,
    created_at: '2026-03-20T10:00:00Z',
    tts_audio_path: '/audio/1.mp3',
  },
  {
    id: 2,
    conversation_id: 1,
    role: 'user',
    content: 'Quiero un café con leche, por favor.',
    input_source: 'keyboard',
    created_at: '2026-03-20T10:01:00Z',
    tts_audio_path: null,
  },
]

// ── SSE helpers ───────────────────────────────────────────────────────────────

/** Build a complete SSE body for the chat open stream. */
export function makeOpenSseBody(
  tokens: string[],
  messageId: number,
  fullContent: string,
): string {
  const lines = tokens.map((t) => `data: ${JSON.stringify({ token: t })}\n\n`)
  lines.push(
    `data: ${JSON.stringify({ done: true, message_id: messageId, full_content: fullContent })}\n\n`,
  )
  return lines.join('')
}

/** Build a complete SSE body for the chat message stream. */
export function makeMessageSseBody(
  userMessageId: number,
  tokens: string[],
  assistantMessageId: number,
): string {
  const lines: string[] = []
  lines.push(
    `data: ${JSON.stringify({ event: 'user_message_saved', message_id: userMessageId })}\n\n`,
  )
  for (const t of tokens) {
    lines.push(`data: ${JSON.stringify({ token: t })}\n\n`)
  }
  lines.push(`data: ${JSON.stringify({ done: true, message_id: assistantMessageId })}\n\n`)
  return lines.join('')
}

/** Build an SSE body whose turn is a correction and nothing else (Strict, flagged). */
export function makeCorrectionSseBody(
  userMessageId: number,
  notes: Array<Record<string, unknown>>,
  options: { awaitingRetry?: boolean } = {},
): string {
  const { awaitingRetry = true } = options
  const lines: string[] = []
  lines.push(
    `data: ${JSON.stringify({ event: 'user_message_saved', message_id: userMessageId })}\n\n`,
  )
  lines.push(
    `data: ${JSON.stringify({
      event: 'feedback',
      message_id: userMessageId,
      awaiting_retry: awaitingRetry,
      notes,
    })}\n\n`,
  )
  lines.push(`data: ${JSON.stringify({ done: true, message_id: null })}\n\n`)
  return lines.join('')
}

/** Build an SSE body that carries a feedback frame and then streams a reply. */
export function makeMessageWithFeedbackSseBody(
  userMessageId: number,
  notes: Array<Record<string, unknown>>,
  tokens: string[],
  assistantMessageId: number,
): string {
  const lines: string[] = []
  lines.push(
    `data: ${JSON.stringify({ event: 'user_message_saved', message_id: userMessageId })}\n\n`,
  )
  lines.push(
    `data: ${JSON.stringify({
      event: 'feedback',
      message_id: userMessageId,
      awaiting_retry: false,
      notes,
    })}\n\n`,
  )
  for (const t of tokens) {
    lines.push(`data: ${JSON.stringify({ token: t })}\n\n`)
  }
  lines.push(`data: ${JSON.stringify({ done: true, message_id: assistantMessageId })}\n\n`)
  return lines.join('')
}

/** Build a complete SSE body for the helper stream. */
export function makeHelperSseBody(tokens: string[]): string {
  const lines = tokens.map((t) => `data: ${JSON.stringify({ token: t })}\n\n`)
  lines.push(`data: ${JSON.stringify({ done: true })}\n\n`)
  return lines.join('')
}

// ── Route helpers ─────────────────────────────────────────────────────────────

/** Set up all common API mocks needed for the home page. */
export async function mockHomeApis(page: Page) {
  await page.route('/api/scenarios/current', (route) =>
    route.fulfill({ json: mockScenario }),
  )
  await page.route('/api/scenarios/next**', (route) =>
    route.fulfill({ json: mockScenario2 }),
  )
  await page.route('/api/conversations', (route) => {
    if (route.request().method() === 'POST') {
      return route.fulfill({ json: mockConversation })
    }
    return route.fulfill({ json: [mockConversation, mockConversationCompleted] })
  })
  await mockPracticeLanguagesApi(page)
}

interface ChatApiOptions {
  openTokens?: string[]
  openMessageId?: number
  openFullContent?: string
}

/** Set up all common API mocks needed for the chat page. */
export async function mockChatApis(page: Page, options: ChatApiOptions = {}) {
  const {
    openTokens = ['¡Hola', '! ¿Cómo', ' estás?'],
    openMessageId = 1,
    openFullContent = '¡Hola! ¿Cómo estás?',
  } = options

  await page.route('/api/settings', (route) =>
    route.fulfill({ json: mockSettings }),
  )
  await mockLlmProviders(page)
  await mockConversationLevelsApi(page)
  await mockPracticeLanguagesApi(page)
  await mockConversationRoutes(page)
  await mockOpeningRoutes(page, makeOpenSseBody(openTokens, openMessageId, openFullContent))
  await mockWarmSession(page)
}

/** Conversation 1 with no saved messages or feedback; a PATCH ends it. */
export async function mockConversationRoutes(page: Page) {
  await page.route('/api/conversations/1', (route) => {
    if (route.request().method() === 'PATCH') {
      return route.fulfill({ json: { ...mockConversation, status: 'completed' } })
    }
    return route.fulfill({ json: mockConversation })
  })
  await page.route('/api/conversations/1/messages', (route) =>
    route.fulfill({ json: [] }),
  )
  await page.route('/api/corrections/conversations/1', (route) =>
    route.fulfill({ json: emptyConversationFeedback }),
  )
}

/** Conversation 1's opening stream, and silent audio for every spoken reply. */
export async function mockOpeningRoutes(page: Page, openSseBody: string) {
  await page.route('/api/chat/1/open', (route) =>
    route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
      body: openSseBody,
    }),
  )
  await page.route('/api/audio/tts/**', (route) =>
    route.fulfill({ status: 200, body: '' }),
  )
}

/**
 * Mock the conversation warm-up endpoint and record each request's method.
 * `status` lets a test serve a failure; the chat screen must ignore it either way.
 */
export async function mockWarmSession(
  page: Page,
  options: { conversationId?: number; status?: number } = {},
) {
  const { conversationId = 1, status = 202 } = options
  const calls: string[] = []
  await page.route(`/api/chat/${conversationId}/session`, (route) => {
    calls.push(route.request().method())
    const body = status === 202 ? { status: 'warming' } : { detail: 'Internal error' }
    return route.fulfill({ status, json: body })
  })
  return { calls }
}

/** Replace the browser microphone with a recorder that yields one small clip on stop. */
export async function stubMicrophone(page: Page) {
  await page.addInitScript(() => {
    class FakeRecorder {
      ondataavailable: ((e: { data: Blob }) => void) | null = null
      onstop: (() => void) | null = null
      state = 'inactive'
      start() {
        this.state = 'recording'
      }
      stop() {
        this.state = 'inactive'
        this.ondataavailable?.({ data: new Blob(['x'], { type: 'audio/webm' }) })
        this.onstop?.()
      }
    }
    // @ts-expect-error test double
    window.MediaRecorder = FakeRecorder
    // @ts-expect-error test double
    window.MediaRecorder.isTypeSupported = () => true
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }),
      },
    })
  })
}

/** What the server hears in each recording from now on. */
export async function mockTranscription(page: Page, text: string, confidence = 0.9) {
  await page.route('/api/audio/transcribe', (route) =>
    route.fulfill({
      json: { text, detected_language: 'es', confidence, is_low_confidence: confidence < 0.55 },
    }),
  )
}

/** Press the microphone, then Stop. */
export async function recordSpeech(page: Page) {
  await page.getByRole('button', { name: 'Start recording' }).click()
  await page.getByRole('button', { name: 'Stop recording' }).click()
}

/**
 * The German conversation (`mockGermanConversation`, id 3) with no saved messages, its opening
 * line, and every catalogue it loads. Returns the audio requests made, for voice checks.
 */
export async function mockGermanChatApis(page: Page, languages: unknown[] = mockPracticeLanguages) {
  const id = mockGermanConversation.id
  const ttsRequests: string[] = []
  await page.route('/api/settings', (route) => route.fulfill({ json: mockSettings }))
  await mockLlmProviders(page)
  await mockConversationLevelsApi(page)
  await mockPracticeLanguagesApi(page, languages)
  await page.route(`/api/conversations/${id}`, (route) =>
    route.fulfill({ json: mockGermanConversation }),
  )
  await page.route(`/api/conversations/${id}/messages`, (route) => route.fulfill({ json: [] }))
  await page.route(`/api/corrections/conversations/${id}`, (route) =>
    route.fulfill({ json: { ...emptyConversationFeedback, conversation_id: id } }),
  )
  await page.route(`/api/chat/${id}/open`, (route) =>
    route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
      body: makeOpenSseBody(['Guten', ' Tag!'], 30, 'Guten Tag!'),
    }),
  )
  await page.route('/api/audio/tts/**', (route) => {
    ttsRequests.push(route.request().url())
    return route.fulfill({ status: 200, body: '' })
  })
  await mockWarmSession(page, { conversationId: id })
  return { ttsRequests }
}

// ── Flashcards by practice language (006) ─────────────────────────────────────

export type PracticeLanguageId = 'es' | 'de'

/** Serve the stored practice language and the language catalogue the Flashcards pages load. */
export async function mockPracticeLanguageSetting(page: Page, language: PracticeLanguageId) {
  await page.route('/api/settings', (route) =>
    route.fulfill({ json: { ...mockSettings, target_language: language } }),
  )
  await mockPracticeLanguagesApi(page)
}

/** Matches the deck collection with any query string, but not `/decks/{id}`. */
export const isDeckCollection = (url: URL) => url.pathname === '/api/flashcards/decks'

/**
 * The `language` a flashcards collection request carries. A request without one is answered
 * 422, as the backend does, so a page that forgets it fails its test.
 */
export function requestedLanguage(route: Route): string | null {
  const language = new URL(route.request().url()).searchParams.get('language')
  if (language === null) {
    void route.fulfill({ status: 422, json: { detail: 'language is required' } })
  }
  return language
}

export const mockGermanWords = [
  {
    id: 11,
    word: 'Haus',
    translation: 'house',
    target_language: 'de',
    native_language: 'en',
    classification: 'not_practiced',
    manual_override: false,
    saved_at: '2026-03-23T10:00:00Z',
    source_conversation_id: 3,
  },
  {
    id: 12,
    word: 'Straße',
    translation: 'street',
    target_language: 'de',
    native_language: 'en',
    classification: 'difficult',
    manual_override: false,
    saved_at: '2026-03-24T10:00:00Z',
    source_conversation_id: 3,
  },
]

// ── Podcasts (007 contracts §1, §2, §6, §7) ───────────────────────────────────

const LUCIA_HOST = {
  slot: 'lead',
  name: 'Lucía',
  personality_id: 'enthusiast',
  voice_key: 'es_AR-daniela-high',
  show_role: 'host',
  angle: null,
}

const MARCO_HOST = {
  slot: 'second',
  name: 'Marco',
  personality_id: 'dry_sceptic',
  voice_key: 'es_ES-davefx-medium',
  show_role: 'co_host',
  angle: null,
}

/** A ready-made show's draft, as a setup screen sends it back. */
export const showDraftFixture = {
  source: 'ready_made',
  show_id: 'weekend-food-talk',
  saved_show_id: null as number | null,
  title: 'Weekend Food Talk',
  premise: 'Two food lovers swap weekend cooking wins and disasters.',
  topic: 'food',
  learner_role: 'guest',
  language: 'es',
  hosts: [LUCIA_HOST, MARCO_HOST],
}

/** A series summary as listings carry it (010 contracts §1): one episode done, none unfinished. */
export const seriesSummaryFixture = {
  series_id: 4,
  episode_count: 1,
  next_episode_number: 2,
  unfinished_episode: null as { conversation_id: number; episode_number: number } | null,
}

type SeriesSummaryFixture = typeof seriesSummaryFixture

/** A show as `GET /api/podcasts/catalog` lists it (010 contracts §1). */
export function showListingFixture<T extends object = typeof showDraftFixture>(
  draft: T = showDraftFixture as T,
  state: { is_favourite?: boolean; series?: SeriesSummaryFixture | null } = {},
) {
  return { ...draft, is_favourite: state.is_favourite ?? false, series: state.series ?? null }
}

const OTHER_SHOWS = [
  ['tech-for-normal-people', 'Tech for Normal People', 'technology', 'caller'],
  ['game-day', 'Game Day', 'sport', 'co_host'],
  ['on-the-road', 'On the Road', 'travel', 'guest'],
  ['screen-and-sound', 'Screen & Sound', 'film and music', 'co_host'],
  ['nine-to-five', 'Nine to Five', 'work life', 'caller'],
].map(([show_id, title, topic, learner_role]) =>
  showListingFixture({
    ...showDraftFixture,
    show_id,
    title,
    topic,
    learner_role,
    premise: `A show about ${topic}.`,
  }),
)

export const mockPodcastCatalog = {
  language: 'es',
  language_name: 'Spanish',
  formats: [
    { format_id: 'one_host', label: 'One host', host_count: 1, is_learner_speaking: true, description: 'You and one host.', has_jump_in: true, has_pass: false },
    { format_id: 'panel', label: 'Panel', host_count: 2, is_learner_speaking: true, description: 'You and two hosts.', has_jump_in: true, has_pass: true },
    { format_id: 'listen', label: 'Listen', host_count: 2, is_learner_speaking: false, description: 'Two hosts talk; you listen.', has_jump_in: false, has_pass: false },
  ],
  lengths: [
    { length_id: 'short', label: 'Short', target_host_lines: 10, is_default: false },
    { length_id: 'medium', label: 'Medium', target_host_lines: 20, is_default: true },
    { length_id: 'long', label: 'Long', target_host_lines: 40, is_default: false },
  ],
  personalities: [
    { personality_id: 'enthusiast', label: 'Enthusiast', description: 'Excited about everything and quick to share.' },
    { personality_id: 'dry_sceptic', label: 'Dry sceptic', description: 'Unimpressed until convinced, with a dry sense of humour.' },
    { personality_id: 'joker', label: 'Joker', description: 'Never misses a chance for a joke.' },
  ],
  shows: [showListingFixture(), ...OTHER_SHOWS] as ReturnType<typeof showListingFixture>[],
  my_shows: [] as ReturnType<typeof showListingFixture>[],
  voices: { installed_count: 2, shared_voice_notice: null as string | null, unavailable_message: null as string | null },
}

export const mockPodcastPreferences = {
  last_format: 'one_host',
  is_show_text_on: false,
  interests: [] as string[],
  learner_name: null as string | null,
}

const EPISODE_HOSTS = [
  { host_id: 11, ...LUCIA_HOST, personality_label: 'Enthusiast', is_voice_available: true, voice_unavailable_message: null as string | null },
  { host_id: 12, ...MARCO_HOST, personality_label: 'Dry sceptic', is_voice_available: true, voice_unavailable_message: null as string | null },
]

const FORMAT_LABELS: Record<string, string> = { one_host: 'One host', panel: 'Panel', listen: 'Listen' }

/** A new episode of Weekend Food Talk with no lines yet, awaiting its opening. */
export function episodeFixture(format: 'one_host' | 'panel' | 'listen') {
  return {
    conversation_id: 57,
    status: 'active',
    language: 'es',
    language_name: 'Spanish',
    native_language_name: 'English',
    show: {
      title: showDraftFixture.title,
      premise: showDraftFixture.premise,
      topic: showDraftFixture.topic,
      learner_role: 'guest',
      source: 'ready_made',
      show_id: showDraftFixture.show_id,
    },
    format,
    format_label: FORMAT_LABELS[format],
    length: 'short',
    target_host_lines: 10,
    learner_name: null as string | null,
    hosts: format === 'one_host' ? EPISODE_HOSTS.slice(0, 1) : EPISODE_HOSTS,
    shared_voice_notice: null as string | null,
    turn: 'hosts',
    awaiting: 'opening' as string | null,
    can_jump_in: false,
    can_pass: false,
    lines: [] as unknown[],
  }
}

export interface LineFixture {
  message_id: number
  host_id: number | null
  content: string
  intent?: string | null
  invites_learner?: boolean
}

/** A line object as `line` frames and `GET /api/podcasts/episodes/{id}` carry it. */
export function lineFixture(line: LineFixture) {
  return {
    speaker: line.host_id === null ? 'learner' : 'host',
    intent: null,
    invites_learner: false,
    is_revealed: false,
    created_at: '2026-09-28T10:00:00Z',
    ...line,
  }
}

/** One `line` frame followed by its `done` frame, with the turn state after the line. */
export function lineFrame(line: LineFixture, turn: string, awaiting: string | null = null) {
  return [
    { event: 'line', line: lineFixture(line), turn, awaiting },
    { done: true, turn, awaiting, can_jump_in: false, can_pass: false },
  ]
}

/** Build an SSE body from frames, e.g. `makeLineSseBody(lineFrame(...))`. */
export function makeLineSseBody(frames: unknown[]): string {
  return frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join('')
}

// ── Configurable podcast shows (011 contracts §1, §4, §6, §8) ─────────────────

/** `episode_options` of the catalogue, exactly as contracts §1 shows it. */
export const episodeOptions = {
  styles: [
    { style_id: 'conversation', label: 'Conversation', description: 'Lots of back-and-forth.', is_default: false },
    { style_id: 'balanced', label: 'Balanced', description: 'Some talk, some explaining.', is_default: true },
    { style_id: 'presented', label: 'Presented', description: 'The hosts mostly explain and tell stories, like a radio show.', is_default: false },
  ],
  line_lengths: [
    { line_length_id: 'short', label: 'Short', is_default: false },
    { line_length_id: 'medium', label: 'Medium', is_default: true },
    { line_length_id: 'long', label: 'Long', is_default: false },
  ],
  invite_frequencies: [
    { invite_frequency_id: 'often', label: 'Often', is_default: false },
    { invite_frequency_id: 'sometimes', label: 'Sometimes', is_default: true },
    { invite_frequency_id: 'rarely', label: 'Rarely', is_default: false },
  ],
  learner_roles: [
    { learner_role: 'guest', label: 'Guest' },
    { learner_role: 'co_host', label: 'Co-host' },
    { learner_role: 'caller', label: 'Caller' },
  ],
  today_subject_max_length: 120,
}

/** Suggest subjects' answers (contracts §8a): three subjects, and nothing new. */
export const subjectSuggestions = { subjects: ['why bread goes stale', 'why onions make you cry', 'why toast lands butter-side down'] }
export const noSubjectSuggestions = { subjects: [] as string[] }

/** The catalogue with Episode settings, as an 011 server serves it. */
export const catalogWithEpisodeOptions = () => ({ ...mockPodcastCatalog, episode_options: episodeOptions })

/** A guest cast for one episode (contracts §8): Marco, an Expert, in the second chair. */
export const guestDraft = {
  slot: 'second',
  name: 'Marco',
  personality_id: 'expert',
  voice_key: 'es_ES-davefx-medium',
  show_role: 'co_host',
  angle: null as string | null,
}

export interface StreamedLineOptions {
  conversationId?: number
  messageId?: number
  hostId?: number
  streamId?: string
  turn?: string
  awaiting?: string | null
}

/** The contracts §4 SSE frames of a streamed host line: started, one part per text, line, done. */
export function streamedLineFrames(parts: string[], options: StreamedLineOptions = {}) {
  const { conversationId = 57, messageId = 101, hostId = 11, streamId = 'stream-1', turn = 'hosts' } = options
  const awaiting = options.awaiting === undefined ? 'continue' : options.awaiting
  const audioUrl = (index: number) => `/api/podcasts/episodes/${conversationId}/parts/${streamId}/${index}`
  const line = { message_id: messageId, host_id: hostId, content: parts.join(' '), intent: 'react' }
  return [
    { event: 'line_started', stream_id: streamId, host_id: hostId },
    ...parts.map((text, index) => ({ event: 'line_part', stream_id: streamId, index, text, audio_url: audioUrl(index) })),
    ...lineFrame(line, turn, awaiting),
  ]
}

/** A valid, very short silent WAV, so a part plays and ends in the browser. */
export function silentWav(): Buffer {
  const samples = 400
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + samples * 2, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(8000, 24)
  header.writeUInt32LE(16000, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(samples * 2, 40)
  return Buffer.concat([header, Buffer.alloc(samples * 2)])
}

/** Serve every part of a streamed line as a silent WAV, recording the order they are asked for. */
export async function mockPartAudio(page: Page, conversationId = 57) {
  const requested: string[] = []
  await page.route(`/api/podcasts/episodes/${conversationId}/parts/**`, (route) => {
    requested.push(new URL(route.request().url()).pathname)
    return route.fulfill({ status: 200, headers: { 'Content-Type': 'audio/wav' }, body: silentWav() })
  })
  return { requested }
}

export interface PodcastRouteOptions {
  episode?: ReturnType<typeof episodeFixture>
  preferences?: typeof mockPodcastPreferences
  catalog?: typeof mockPodcastCatalog
}

/** Mock the Podcasts, setup and episode screens' reads. Line streams are mocked per test. */
export async function mockPodcastApis(page: Page, options: PodcastRouteOptions = {}) {
  const episode = options.episode ?? episodeFixture('one_host')
  await page.route('/api/podcasts/catalog', (route) => route.fulfill({ json: options.catalog ?? mockPodcastCatalog }))
  await page.route('/api/podcasts/preferences', (route) => route.fulfill({ json: options.preferences ?? mockPodcastPreferences }))
  await page.route('/api/podcasts/episodes', (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 201, json: episode }) : route.fulfill({ json: [] }),
  )
  await page.route(`/api/podcasts/episodes/${episode.conversation_id}`, (route) => route.fulfill({ json: episode }))
  await page.route(`/api/podcasts/episodes/${episode.conversation_id}/session`, (route) =>
    route.fulfill({ status: 202, json: { status: 'warming' } }),
  )
  await page.route('/api/audio/tts/**', (route) => route.fulfill({ status: 200, body: '' }))
  await page.route('/api/settings', (route) => route.fulfill({ json: mockSettings }))
  await mockConversationLevelsApi(page)
  await mockPracticeLanguagesApi(page)
}

/** Serve `bodies` in order to successive POSTs of one episode action (e.g. `next`). */
export async function mockLineStream(page: Page, action: string, bodies: string[], conversationId = 57) {
  const requests: unknown[] = []
  await page.route(`/api/podcasts/episodes/${conversationId}/${action}`, (route) => {
    requests.push(route.request().postDataJSON?.() ?? null)
    const body = bodies[Math.min(requests.length - 1, bodies.length - 1)]
    return route.fulfill({ status: 200, headers: { 'Content-Type': 'text/event-stream' }, body })
  })
  return { requests }
}

// ── Conversation summary (007 US6, contracts §9) ──────────────────────────────

export function summaryFixture(conversationId = 1, points = [
  { conversation_language: 'Pides un café con leche.', english: 'You order a white coffee.' },
  { conversation_language: 'Ahora preguntas el precio.', english: 'Now you ask the price.' },
]) {
  return {
    status: 'ready',
    conversation_id: conversationId,
    up_to_message_id: 9,
    conversation_language: 'es',
    conversation_language_name: 'Spanish',
    native_language_name: 'English',
    points,
  }
}

export const TOO_EARLY_SUMMARY = {
  status: 'too_early',
  message: "There's nothing to summarise yet. Come back after the next line.",
}

/** Settings whose summary language follows the learner's PUTs, and the PUT bodies sent. */
export async function mockSummarySettings(page: Page, initial: 'conversation' | 'native' = 'conversation') {
  const puts: unknown[] = []
  let summaryLanguage = initial
  await page.route('/api/settings', (route) => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON()
      puts.push(body)
      summaryLanguage = body.summary_language ?? summaryLanguage
    }
    return route.fulfill({ json: { ...mockSettings, summary_language: summaryLanguage } })
  })
  return { puts }
}

export const generatedShowFixture = {
  ...showDraftFixture,
  source: 'generated',
  show_id: null as string | null,
  title: 'Night Shift Abroad',
  premise: 'Two nurses swap stories about working far from home.',
  topic: 'living abroad as a nurse',
}
export const IDEA_DECLINED = "That idea can't become a show here. Try a different topic, or press Surprise me."
export const IDEA_NEEDED = "Type a few words about the show you'd like, or press Surprise me."

/** Serve `drafts` in order to successive POSTs of `/shows/generate`, recording each body.
 * An entry with a `detail` is served as the 422 refusal it describes. */
export async function mockShowGeneration(page: Page, drafts: unknown[]) {
  const requests: Record<string, unknown>[] = []
  await page.route('/api/podcasts/shows/generate', (route) => {
    requests.push(route.request().postDataJSON())
    const draft = drafts[Math.min(requests.length, drafts.length) - 1] as { detail?: string }
    return draft.detail ? route.fulfill({ status: 422, json: { detail: draft.detail, can_surprise: true } }) : route.fulfill({ json: draft })
  })
  return requests
}

// ── Recurring shows (010 contracts §1, §4, §5) ────────────────────────────────

/** Big Little Questions with Hugo and Inés, as its series lists it. */
export const seriesShowFixture = showListingFixture(
  {
    ...showDraftFixture,
    show_id: 'big-little-questions',
    title: 'Big Little Questions',
    premise: 'Everyday curiosities, from why toast lands butter-side down onwards.',
    topic: 'everyday curiosities',
    hosts: [
      { ...LUCIA_HOST, name: 'Hugo', personality_id: 'curious_interviewer', voice_key: 'es_ES-davefx-medium' },
      { ...MARCO_HOST, name: 'Inés', personality_id: 'expert', voice_key: 'es_AR-daniela-high' },
    ],
  },
  { series: seriesSummaryFixture },
)

const SERIES_HOST_VIEW = {
  show_role: 'host',
  has_history: true,
  is_new_next_episode: false,
  is_voice_available: true,
  voice_unavailable_message: null as string | null,
}

/** `GET /api/podcasts/series/4` after one episode, with what the hosts remember. */
export function seriesDetailFixture(overrides: Record<string, unknown> = {}) {
  return {
    series_id: 4,
    language: 'es',
    show: seriesShowFixture,
    episode_count: 1,
    next_episode_number: 2,
    unfinished_episode: null as { conversation_id: number; episode_number: number } | null,
    memory_status: 'up_to_date',
    hosts: [
      { ...SERIES_HOST_VIEW, slot: 'lead', name: 'Hugo', personality_id: 'curious_interviewer', personality_label: 'Curious interviewer', voice_key: 'es_ES-davefx-medium' },
      { ...SERIES_HOST_VIEW, slot: 'second', name: 'Inés', personality_id: 'expert', personality_label: 'Expert', voice_key: 'es_AR-daniela-high', show_role: 'co_host' },
    ],
    remembered: {
      topics: [{ point_id: 17, text: 'Why we yawn', episode_number: 1 }],
      about_learner: [{ point_id: 12, text: 'You hate mornings.', episode_number: 1 }],
    },
    ...overrides,
  }
}

/** A Big Little Questions series with its usual settings (011 contracts §6): One host, standard. */
export function seriesWithSettings(overrides: Record<string, unknown> = {}) {
  return seriesDetailFixture({
    usual_settings: {
      format: 'one_host',
      length: 'medium',
      style: 'balanced',
      line_length: 'medium',
      invite_frequency: 'sometimes',
      learner_role: 'guest',
    },
    is_standard: true,
    second_role_personality_id: 'expert',
    ...overrides,
  })
}

/** A Panel series whose two hosts have both been on the show (011 US4): a guest replaces one. */
export function panelSeriesWithSettings() {
  const detail = seriesWithSettings()
  return {
    ...detail,
    usual_settings: { ...detail.usual_settings, format: 'panel' },
    is_standard: false,
    hosts: detail.hosts.map((host) => ({ ...host, has_taken_part: true })),
  }
}

/** Episode 2 with Marco as the guest in Inés' chair (011 contracts §5). */
export function guestEpisodeFixture() {
  const episode = seriesEpisodeFixture(2, 'panel')
  const [lead, second] = episode.hosts
  return {
    ...episode,
    hosts: [{ ...lead, name: 'Hugo', is_guest: false }, { ...second, name: guestDraft.name, is_guest: true }],
    away_host_name: 'Inés' as string | null,
  }
}

/** `POST /api/podcasts/shows/discover`: three fresh suggestions (010 contracts §4). */
export const suggestionsFixture = {
  suggestions: [
    ['Night Trains of Europe', 'night trains', 'Sleeper trains, border crossings and dining cars.'],
    ['Plant Parents', 'houseplants', 'Keeping a jungle alive in a small flat.'],
    ['Board Game Night', 'board games', 'Rules, rivalries and the games worth buying.'],
  ].map(([title, topic, premise]) => ({ ...showDraftFixture, source: 'suggested', show_id: null, title, topic, premise })),
}

/** Episode 2 of Big Little Questions' series, as `POST /api/podcasts/episodes` returns it. */
export function seriesEpisodeFixture(episodeNumber = 2, format: 'one_host' | 'panel' | 'listen' = 'one_host') {
  const base = episodeFixture(format)
  return {
    ...base,
    show: { ...base.show, title: seriesShowFixture.title, premise: seriesShowFixture.premise, show_id: seriesShowFixture.show_id },
    series: { series_id: 4, episode_number: episodeNumber } as { series_id: number; episode_number: number } | null,
  }
}

/** The catalogue with Big Little Questions' series listed after the ready-made shows. */
export function catalogWithSeries(show: ReturnType<typeof showListingFixture> = seriesShowFixture) {
  return { ...mockPodcastCatalog, shows: [...mockPodcastCatalog.shows, show] }
}

export interface SeriesRouteOptions {
  detail?: ReturnType<typeof seriesDetailFixture>
  /** What `?wait=true` answers, in order; the last repeats. */
  waits?: { status: string; detail?: string }[]
  /** Hold every wait until the returned function is called. */
  holdWaits?: boolean
}

/** Mock `GET /series/4` and its memory catch-ups; returns the wait requests made. */
export async function mockSeriesApis(page: Page, options: SeriesRouteOptions = {}) {
  const waitRequests: string[] = []
  let release: () => void = () => undefined
  const held = options.holdWaits ? new Promise<void>((resolve) => { release = resolve }) : Promise.resolve()
  await page.route('/api/podcasts/series/4', (route) => route.fulfill({ json: options.detail ?? seriesDetailFixture() }))
  await page.route('/api/podcasts/series/4/memory**', async (route) => {
    if (!route.request().url().includes('wait=true')) return route.fulfill({ status: 202, json: { status: 'started' } })
    waitRequests.push(route.request().url())
    await held
    const waits = options.waits ?? [{ status: 'up_to_date' }]
    return route.fulfill({ json: waits[Math.min(waitRequests.length, waits.length) - 1] })
  })
  return { waitRequests, release: () => release() }
}

// ── Themed drop-downs (010 research R11) ──────────────────────────────────────

type Name = string | RegExp

/** The themed drop-down named `label`. A string name matches exactly. */
export const combobox = (page: Page, label: Name) =>
  page.getByRole('combobox', { name: label, exact: typeof label === 'string' })

/** Open the themed drop-down named `label` and choose the option named `optionName`. */
export async function chooseOption(page: Page, label: Name, optionName: Name) {
  await combobox(page, label).click()
  await page.getByRole('listbox').getByRole('option', { name: optionName, exact: typeof optionName === 'string' }).click()
}

/** The option labels of the themed drop-down named `label`, read by opening and closing it. */
export async function optionLabels(page: Page, label: Name): Promise<string[]> {
  await combobox(page, label).click()
  const labels = await page.getByRole('listbox').getByRole('option').allTextContents()
  await page.keyboard.press('Escape')
  return labels
}

const channels = (rgb: string): number[] => (rgb.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)

const luminance = (rgb: string): number => {
  const [r, g, b] = channels(rgb).map((value) => {
    const c = value / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The WCAG 2 contrast ratio of two computed `rgb()` colours (1 to 21). */
export function contrastRatio(foreground: string, background: string): number {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}

// ── Guided practice (012) ─────────────────────────────────────────────────────

const GUIDED_ID = mockGuidedConversation.id
/** Where each guided request goes, for a test that holds one or makes it fail. */
export const GUIDED_URLS = {
  page: `/chat/${GUIDED_ID}`,
  resume: `/api/guided/${GUIDED_ID}/resume`,
  state: `/api/guided/${GUIDED_ID}`,
  goal: `/api/guided/${GUIDED_ID}/goal`,
  swap: `/api/guided/${GUIDED_ID}/goal/swap`,
  speech: `/api/guided/${GUIDED_ID}/goals/*/speech`,
  attempts: `/api/guided/${GUIDED_ID}/attempts`,
  open: `/api/chat/${GUIDED_ID}/open`,
  reply: `/api/chat/${GUIDED_ID}/reply`,
  check: `/api/guided/${GUIDED_ID}/attempts/*/check`,
  continue: `/api/guided/${GUIDED_ID}/attempts/*/continue`,
  attempt: `/api/guided/${GUIDED_ID}/attempts/*`,
}
/** What a check can find. `null` accepts the attempt. */
export const VERDICTS = {
  missed: { state: 'missed', feedback: "Nearly. You didn't say when: tomorrow morning.", marks: [{ start: 45, end: 61 }] },
  nothing: { state: 'missed', feedback: 'Not yet. This goal did not come across.', marks: [{ start: 0, end: 62 }] },
  native: { state: 'native', feedback: 'That was in English. Try it in Spanish. A hint can help.', marks: [] },
  misheard: { state: 'missed', feedback: "Nearly. You didn't say when: tomorrow morning. It may also have been misheard.", marks: [{ start: 45, end: 61 }] },
  failed: { state: 'failed', feedback: 'Your meaning could not be checked. Your words are kept.', marks: [] },
}
type Verdict = (typeof VERDICTS)[keyof typeof VERDICTS]
interface PendingAttempt { attempt_id: string; content: string; state: string; feedback: string | null; marks: { start: number; end: number }[]; replaces_message_id: number | null }
/** What is said and wanted, in order. Each partner line has the goal of the same number. */
export const GUIDED_SCRIPT = [
  { line: '¡Buenos días! ¿En qué puedo ayudarle?', goal: 'Say that you want two tickets to Seville for tomorrow morning.' },
  { line: 'Muy bien. Hay un tren a las nueve. ¿Quiere asientos juntos?', goal: 'Say yes, and ask for one of them to be by the window.' },
  { line: 'De acuerdo. ¿Cómo quiere pagar?', goal: 'Say that you will pay by card.' },
  { line: 'Perfecto. ¿Algo más?', goal: 'Ask which platform the train leaves from.' },
  { line: 'Sale de la vía cuatro. ¿Tiene equipaje?', goal: 'Say that you have two large suitcases.' },
  { line: 'No hay problema. ¡Buen viaje!', goal: 'Say thank you and goodbye.' },
]
const NO_HINTS = { words: [] as { word: string; meaning: string }[], start: null as string | null, phrase: null as string | null }

/** What follows a redone message, in place of the script. */
export const GUIDED_REDONE = { line: 'Claro, para mañana por la mañana. ¿Ida y vuelta?', goal: 'Say that you only need one way.' }

/** The answer to an attempt with an old round. */
export const GUIDED_CHANGED = 'The chat has changed. Check it and send again.'

/** What "Something else" brings, in order. */
export const GUIDED_OTHER_GOALS = ['Ask what time the next train to Seville leaves.', 'Ask whether the train is direct.']

/** What the real server saves and answers for one guided chat. An attempt without a verdict is accepted. */
export class GuidedServer {
  /** The attempts that arrived. */
  readonly attempts: Record<string, unknown>[] = []
  readonly goals: { id: number; text: string; hints_opened: number; hints: typeof NO_HINTS }[] = []
  private readonly lines: { id: number; role: string; content: string }[] = []
  private nextLineId = 1
  private nextGoalId = 50
  private isRedone = false
  private swaps = 0
  private stateNumber = 0
  private round = 1
  private readonly continued = new Set<number>()
  /** What the next checks will find, in order. */
  readonly verdicts: (Verdict | null)[] = []
  attempt: PendingAttempt | null = null
  isEnded = false

  get messages() {
    return this.lines
  }

  addPartnerLine() {
    const { line } = this.isRedone ? GUIDED_REDONE : GUIDED_SCRIPT[this.countOf('assistant')]
    return this.addLine('assistant', line)
  }

  addGoal() {
    if (this.goals.length < this.countOf('assistant')) {
      const text = (this.isRedone ? GUIDED_REDONE : GUIDED_SCRIPT[this.goals.length]).goal
      this.goals.push({ id: this.nextGoalId++, text, hints_opened: 0, hints: NO_HINTS })
      this.stateNumber += 1
    }
    return this.state()
  }

  /** An attempt arrives and is checked at once. Null if the chat has changed since it was written. */
  send(attempt: Record<string, unknown>) {
    if (attempt.round !== this.round) return null
    this.receive(attempt)
    return this.check()
  }

  /** An attempt arrives, and its check goes on. */
  receive(attempt: Record<string, unknown>) {
    this.attempts.push(attempt)
    const { attempt_id, content, replaces_message_id = null } = attempt as unknown as PendingAttempt
    this.attempt = { attempt_id, content, state: 'checking', feedback: null, marks: [], replaces_message_id }
    this.stateNumber += 1
  }

  /** The check ends, with the next verdict. */
  check() {
    const verdict = this.verdicts.shift()
    if (!this.attempt) return this.state()
    if (!verdict) return this.join()
    this.attempt = { ...this.attempt, ...verdict }
    this.stateNumber += 1
    return this.state()
  }

  /** Another goal for the same line, or null while an attempt is pending. */
  swap(goalId: number) {
    if (this.attempt) return null
    const current = this.goals[this.goals.length - 1]
    if (current?.id === goalId && this.isGoalShowing()) {
      const text = GUIDED_OTHER_GOALS[this.swaps++]
      this.goals[this.goals.length - 1] = { id: this.nextGoalId++, text, hints_opened: 0, hints: NO_HINTS }
      this.round += 1
      this.stateNumber += 1
    }
    return this.state()
  }

  continueAsSaid() {
    return this.attempt ? this.join(true) : this.state()
  }

  /** Only the attempt that is named goes. An earlier one can still be there. */
  drop(attemptId?: string) {
    if (attemptId === undefined || this.attempt?.attempt_id === attemptId) this.attempt = null
    this.round += 1
    this.stateNumber += 1
    return this.state()
  }

  /** The page opens: a redo that was not completed is gone. */
  resume() {
    if (this.attempt?.replaces_message_id != null) this.attempt = null
    this.round += 1
    this.stateNumber += 1
    return this.state()
  }

  private join(isContinued = false) {
    const withdrawn_message_ids = this.withdrawFrom(this.attempt!.replaces_message_id)
    const { id, content } = this.addLine('user', this.attempt!.content)
    if (isContinued) this.continued.add(id)
    this.attempt = null
    this.stateNumber += 1
    return { ...this.state(), joined: { message_id: id, content, withdrawn_message_ids } }
  }

  /** The replaced message goes, with all that came after it. Its own goal stays. */
  private withdrawFrom(messageId: number | null) {
    const first = this.lines.findIndex(({ id }) => id === messageId)
    if (first < 0) return []
    const gone = this.lines.splice(first).map(({ id }) => id)
    this.goals.splice(this.countOf('assistant'))
    this.isRedone = true
    return gone
  }

  /** The partner speaks and the learner answers, `turns` times; then the partner speaks again. */
  playTo(turns: number) {
    for (let turn = 0; turn < turns; turn++) {
      this.addPartnerLine()
      this.addGoal()
      this.addLine('user', `Respuesta ${turn + 1}`)
    }
    this.addPartnerLine()
    this.addGoal()
    return this
  }

  state() {
    const learnerLines = this.lines.filter(({ role }) => role === 'user')
    const nextStep = this.nextStep()
    return {
      next_step: nextStep,
      goal: this.isGoalShowing() ? this.goals[this.goals.length - 1] : null,
      answered_goal: this.isEnded ? null : this.goals[learnerLines.length - 1] ?? null,
      attempt: this.attempt,
      outcomes: Object.fromEntries(learnerLines.map(({ id }) => [id, this.continued.has(id) ? 'continued' : 'met'])),
      latest_learner_message_id: learnerLines[learnerLines.length - 1]?.id ?? null,
      last_message_id: this.lines[this.lines.length - 1]?.id ?? null,
      state_number: this.stateNumber,
      round: this.round,
      joined: null,
    }
  }

  private nextStep() {
    if (this.isEnded) return 'none'
    if (this.lines.length === 0) return 'open'
    if (this.attempt) return this.attempt.state === 'checking' ? 'check' : 'decide'
    if (this.lines[this.lines.length - 1].role === 'user') return 'reply'
    return this.goals.length < this.countOf('assistant') ? 'goal' : 'answer'
  }

  private isGoalShowing() {
    const isPartnerLast = this.lines[this.lines.length - 1]?.role === 'assistant'
    return !this.isEnded && isPartnerLast && this.goals.length === this.countOf('assistant')
  }

  private addLine(role: string, content: string) {
    const line = { id: this.nextLineId++, role, content }
    this.lines.push(line)
    return line
  }

  private countOf(wanted: string) {
    return this.lines.filter(({ role }) => role === wanted).length
  }
}

/** The page waits for its web font before it counts as loaded, and that server can be slow, or offline. */
const doWithoutWebFont = (page: Page) =>
  page.route('https://fonts.googleapis.com/**', (route) =>
    route.fulfill({ contentType: 'text/css', body: '' }),
  )

/**
 * For after each test. When a test ends, its mocks go before its page does, so a request that starts
 * just then, such as a reply's audio, would reach the real API.
 */
export const leavePage = (page: Page) => page.goto('about:blank')

/** Serves a guided chat. Routes that a test adds later come first, and may fall back to these. */
export async function mockGuidedApis(page: Page, server = new GuidedServer()) {
  await doWithoutWebFont(page)
  await mockChatApis(page)
  await mockGuidedConversationRoutes(page, server)
  await page.route(GUIDED_URLS.resume, (route) => route.fulfill({ json: server.resume() }))
  await page.route(GUIDED_URLS.state, (route) => route.fulfill({ json: server.state() }))
  await page.route(GUIDED_URLS.goal, (route) => route.fulfill({ json: server.addGoal() }))
  await page.route(GUIDED_URLS.swap, (route) => {
    const state = server.swap(route.request().postDataJSON().goal_id)
    return state ? route.fulfill({ json: state }) : route.fulfill({ status: 409, json: { detail: 'Finish this attempt first.' } })
  })
  await page.route(GUIDED_URLS.speech, (route) =>
    route.fulfill({ contentType: 'audio/wav', body: silentWav() }),
  )
  await page.route(GUIDED_URLS.attempts, (route) => {
    const state = server.send(route.request().postDataJSON())
    return state ? route.fulfill({ json: state }) : route.fulfill({ status: 409, json: { detail: GUIDED_CHANGED } })
  })
  await page.route(GUIDED_URLS.attempt, (route) =>
    route.fulfill({ json: server.drop(route.request().url().split('/').pop()) }),
  )
  await page.route(GUIDED_URLS.check, (route) => route.fulfill({ json: server.check() }))
  await page.route(GUIDED_URLS.continue, (route) => route.fulfill({ json: server.continueAsSaid() }))
  for (const url of [GUIDED_URLS.open, GUIDED_URLS.reply]) {
    await page.route(url, (route) => {
      const { id, content } = server.addPartnerLine()
      const headers = { 'Content-Type': 'text/event-stream' }
      return route.fulfill({ status: 200, headers, body: makeOpenSseBody([content], id, content) })
    })
  }
  return server
}

async function mockGuidedConversationRoutes(page: Page, server: GuidedServer) {
  await mockWarmSession(page, { conversationId: GUIDED_ID })
  await page.route(`/api/conversations/${GUIDED_ID}`, (route) => {
    server.isEnded = server.isEnded || route.request().method() === 'PATCH'
    const status = server.isEnded ? 'completed' : 'active'
    return route.fulfill({ json: { ...mockGuidedConversation, status } })
  })
  await page.route(`/api/conversations/${GUIDED_ID}/messages`, (route) =>
    route.fulfill({ json: server.messages }),
  )
  await page.route(`/api/corrections/conversations/${GUIDED_ID}`, (route) =>
    route.fulfill({ json: { ...emptyConversationFeedback, conversation_id: GUIDED_ID } }),
  )
}

/** Keeps requests to `url` waiting. The function that it returns lets them, and later ones, pass. */
export async function holdRoute(page: Page, url: string) {
  let release: () => void = () => {}
  const released = new Promise<void>((resolve) => (release = resolve))
  await page.route(url, async (route) => {
    await released
    await route.fallback()
  })
  return () => release()
}

/** Makes the next requests to `url` fail, and lets the later ones pass. */
export async function failRoute(page: Page, url: string, answers: ('lost' | { status: number; detail: string })[]) {
  const left = [...answers]
  await page.route(url, (route) => {
    const answer = left.shift()
    if (!answer) return route.fallback()
    if (answer === 'lost') return route.abort()
    return route.fulfill({ status: answer.status, json: { detail: answer.detail } })
  })
}
