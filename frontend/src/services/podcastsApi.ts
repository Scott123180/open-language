// ---------------------------------------------------------------------------
// Podcast API types (mirror specs/007-podcast-mode/contracts/api.md §1, §2, §6 and
// specs/010-recurring-podcast-shows/contracts/api.md §1–§8 and
// specs/011-configurable-podcast-shows/contracts/api.md §1–§8a)
// ---------------------------------------------------------------------------

import { reportingLostConnection, reportingLostMessage } from './connection'

export type PodcastFormatId = 'one_host' | 'panel' | 'listen'
export type EpisodeLengthId = 'short' | 'medium' | 'long'
export type HostSlot = 'lead' | 'second'
export type LearnerRole = 'guest' | 'co_host' | 'caller'
export type ShowSource = 'ready_made' | 'generated' | 'surprise' | 'suggested'
/** A one-off episode stands alone; a series episode continues its show (010). */
export type EpisodeKind = 'one_off' | 'series'
/** Whether the hosts have caught up on every series episode (010 contracts §5). */
export type MemoryStatus = 'up_to_date' | 'pending' | 'running'
export type LineIntent =
  | 'open'
  | 'greet'
  | 'discuss'
  | 'wrap_up'
  | 'sign_off'
  | 'react'
  | 'explain'
  | 'story'
  | 'answer'
  | 'follow_up'
export type EpisodeStyleId = 'conversation' | 'balanced' | 'presented'
export type HostLineLengthId = 'short' | 'medium' | 'long'
export type InviteFrequencyId = 'often' | 'sometimes' | 'rarely'

/** Whose turn it is: the hosts', the learner's, or nobody's once the episode has finished. */
export type Turn = 'hosts' | 'learner' | 'finished'
/** At the hosts' turn: the opening, a reply to the learner, or the next line on Continue. */
export type Awaiting = 'opening' | 'reply' | 'continue' | null

export interface PodcastFormatOption {
  format_id: PodcastFormatId
  label: string
  host_count: number
  is_learner_speaking: boolean
  description: string
  /** The learner can speak while the hosts have the floor (011: One host and Panel). */
  has_jump_in?: boolean
  /** The learner can pass on an invitation (011: Panel only). */
  has_pass?: boolean
}

export interface EpisodeLengthOption {
  length_id: EpisodeLengthId
  label: string
  target_host_lines: number
  is_default: boolean
}

export interface PersonalityOption {
  personality_id: string
  label: string
  description: string
}

export interface HostDraft {
  slot: HostSlot
  name: string
  personality_id: string
  voice_key: string
  show_role: string
  angle: string | null
}

export interface ShowDraft {
  source: ShowSource
  show_id: string | null
  /** A kept learner-made show's id; null for a ready-made or unsaved show (010). */
  saved_show_id?: number | null
  title: string
  premise: string
  topic: string
  learner_role: LearnerRole
  language: string
  hosts: HostDraft[]
}

export interface UnfinishedEpisode {
  conversation_id: number
  episode_number: number
}

export interface SeriesSummary {
  series_id: number
  episode_count: number
  next_episode_number: number
  unfinished_episode: UnfinishedEpisode | null
}

/** A show as the catalogue lists it: a draft plus the learner's state (010 contracts §1). */
export interface ShowListing extends ShowDraft {
  saved_show_id: number | null
  is_favourite: boolean
  series: SeriesSummary | null
}

export interface CatalogVoices {
  installed_count: number
  shared_voice_notice: string | null
  unavailable_message: string | null
}

export interface PodcastCatalog {
  language: string
  language_name: string
  formats: PodcastFormatOption[]
  lengths: EpisodeLengthOption[]
  personalities: PersonalityOption[]
  shows: ShowListing[]
  my_shows: ShowListing[]
  voices: CatalogVoices
  /** 011: the setup's Episode settings choices. */
  episode_options?: EpisodeOptions
}

export interface PodcastPreferences {
  last_format: PodcastFormatId
  is_show_text_on: boolean
  interests: string[]
  learner_name: string | null
  /** 011: a one-off start's Episode settings, offered on the next setup (FR-013). */
  last_style?: EpisodeStyleId
  last_line_length?: HostLineLengthId
  last_invite_frequency?: InviteFrequencyId
}

export interface EpisodeHost {
  host_id: number
  slot: HostSlot
  name: string
  personality_id: string
  personality_label: string
  voice_key: string
  show_role: string
  is_voice_available: boolean
  voice_unavailable_message: string | null
  /** The guest of a series episode (011 contracts §5). */
  is_guest?: boolean
}

/** How one episode sounds, with its labels; null for an episode from before 011 (contracts §5). */
export interface EpisodeSettings {
  style: EpisodeStyleId
  style_label: string
  line_length: HostLineLengthId
  line_length_label: string
  invite_frequency: InviteFrequencyId
  invite_frequency_label: string
  learner_role: LearnerRole
  today_subject: string | null
}

/** The setup's Episode settings choices, from the server's catalogue (011 contracts §1). */
export interface EpisodeOptions {
  styles: { style_id: EpisodeStyleId; label: string; description: string; is_default: boolean }[]
  line_lengths: { line_length_id: HostLineLengthId; label: string; is_default: boolean }[]
  invite_frequencies: { invite_frequency_id: InviteFrequencyId; label: string; is_default: boolean }[]
  learner_roles: { learner_role: LearnerRole; label: string }[]
  today_subject_max_length: number
}

/** A series' usual settings: its row, or the show's standard settings (011 contracts §6). */
export interface SeriesUsualSettings {
  format: PodcastFormatId
  length: EpisodeLengthId
  style: EpisodeStyleId
  line_length: HostLineLengthId
  invite_frequency: InviteFrequencyId
  learner_role: LearnerRole
}

/** A guest cast for one series episode, as Start sends it back (011 contracts §3, §8). */
export type GuestDraft = Pick<HostDraft, 'slot' | 'name' | 'personality_id' | 'voice_key' | 'show_role'>

export interface EpisodeLine {
  message_id: number
  speaker: 'host' | 'learner'
  host_id: number | null
  content: string
  intent: LineIntent | null
  invites_learner: boolean
  is_revealed: boolean
  created_at: string
}

export interface EpisodeShow {
  title: string
  premise: string
  topic: string
  learner_role: LearnerRole
  source: ShowSource
  show_id: string | null
  saved_show_id?: number | null
}

export interface EpisodeSeries {
  series_id: number
  episode_number: number
}

export interface Episode {
  conversation_id: number
  status: 'active' | 'completed'
  language: string
  language_name: string
  native_language_name: string
  show: EpisodeShow
  format: PodcastFormatId
  format_label: string
  length: EpisodeLengthId
  target_host_lines: number
  learner_name: string | null
  hosts: EpisodeHost[]
  shared_voice_notice: string | null
  turn: Turn
  awaiting: Awaiting
  can_jump_in: boolean
  can_pass: boolean
  lines: EpisodeLine[]
  /** The series and episode number, or null for a one-off (010 contracts §2). */
  series?: EpisodeSeries | null
  /** How the episode sounds; null for an episode from before 011 (011 contracts §5). */
  settings?: EpisodeSettings | null
  /** The regular host a guest replaces in this episode (011 contracts §5). */
  away_host_name?: string | null
}

/** One row of `GET /api/podcasts/episodes`, for labelling Past Chats. */
export interface EpisodeSummaryRow {
  conversation_id: number
  show_title: string
  format: PodcastFormatId
  format_label: string
  host_names: string[]
  language: string
  language_name: string
  status: 'active' | 'completed'
  episode_number?: number | null
}

export interface SeriesHostView {
  slot: HostSlot
  name: string
  personality_id: string
  personality_label: string
  voice_key: string
  show_role: string
  has_history: boolean
  is_new_next_episode: boolean
  is_voice_available: boolean
  voice_unavailable_message: string | null
  /** 011: false until the host has been in an episode, so they read as new to the show. */
  has_taken_part?: boolean
}

/** The settings a series keeps from one episode to the next (011 data-model §3.3). */
export interface SeriesSettings {
  format: PodcastFormatId
  length: EpisodeLengthId
  style: EpisodeStyleId
  line_length: HostLineLengthId
  invite_frequency: InviteFrequencyId
  learner_role: LearnerRole
}

/** What a series episode may keep for later episodes (011 contracts §3). */
export type SeriesSettingName = keyof SeriesSettings

export interface RememberedPoint {
  point_id: number
  /** The English version; the hosts get the conversation-language one. */
  text: string
  episode_number: number
}

/** `GET /api/podcasts/series/{id}`: who the hosts are and what they remember (010 §5). */
export interface SeriesDetail {
  series_id: number
  language: string
  show: ShowListing
  episode_count: number
  next_episode_number: number
  unfinished_episode: UnfinishedEpisode | null
  memory_status: MemoryStatus
  hosts: SeriesHostView[]
  remembered: { topics: RememberedPoint[]; about_learner: RememberedPoint[] }
  /** 011: the series' usual settings, and whether they are the show's standard ones. */
  usual_settings?: SeriesSettings
  is_standard?: boolean
  /** The show's second personality: the expert who joins a One host series for an episode. */
  second_role_personality_id?: string
}

/** What a memory catch-up answers (010 contracts §8). */
export interface CatchUpResult {
  status: 'started' | 'running' | 'up_to_date' | 'failed' | 'timed_out'
  detail?: string | null
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

const BASE = '/api/podcasts'

export interface StartEpisodeBody {
  show: ShowDraft
  format: PodcastFormatId
  length: EpisodeLengthId
  learner_name?: string
  /** A series episode continues the show; a one-off (the server's default) stands alone. */
  kind?: EpisodeKind
  /** 011: how the episode sounds; a missing field takes its default. */
  settings?: EpisodeSettingsRequest
  /** 011: the settings a series episode also keeps for later episodes. */
  from_now_on?: SeriesSettingName[]
  /** 011: one guest for this series episode only. */
  guest?: HostDraft | null
}

/** Cast a guest for one series episode; nothing is stored (011 contracts §8). */
export interface GuestBody {
  language: string
  slot: HostSlot
  format: PodcastFormatId
  personality_id?: string | null
  learner_name?: string | null
  avoid_names?: string[]
}

export interface EpisodeSettingsRequest {
  style?: EpisodeStyleId
  line_length?: HostLineLengthId
  invite_frequency?: InviteFrequencyId
  learner_role?: LearnerRole
  today_subject?: string | null
}

/** The show a subject is suggested for (011 contracts §8a). */
export interface SubjectShow {
  title: string
  premise: string
  topic: string
}

export type PreferencesUpdate = Partial<Pick<PodcastPreferences, 'is_show_text_on' | 'interests' | 'learner_name'>>

const VALUE_ERROR_PREFIX = /^Value error, /

/** A 422 from request validation carries a list; each entry's message is a plain sentence. */
const detailText = (detail: unknown): string | undefined =>
  Array.isArray(detail) ? detail.map((entry) => String(entry?.msg ?? '').replace(VALUE_ERROR_PREFIX, '')).join(' ') : (detail as string | undefined)

async function readError(res: Response): Promise<string> {
  const body = await res.json().catch(() => ({}))
  return detailText(body.detail) ?? `HTTP ${res.status}`
}

async function podcastFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...init?.headers },
    ...init,
  })
  if (!res.ok) throw new Error(await readError(res))
  return res.json() as Promise<T>
}

const jsonBody = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) })

export const getPodcastCatalog = (): Promise<PodcastCatalog> => podcastFetch('/catalog')

export const getPodcastPreferences = (): Promise<PodcastPreferences> => podcastFetch('/preferences')

export const updatePodcastPreferences = (updates: PreferencesUpdate): Promise<PodcastPreferences> =>
  podcastFetch('/preferences', jsonBody('PUT', updates))

export const startEpisode = (body: StartEpisodeBody): Promise<Episode> =>
  podcastFetch('/episodes', jsonBody('POST', body))

/** A show from the learner's idea; a refusal throws the server's plain words (contracts §3). */
export const generateShow = (idea: string, avoidTitles: string[] = []): Promise<ShowDraft> =>
  podcastFetch('/shows/generate', jsonBody('POST', { idea, avoid_titles: avoidTitles }))

export const surpriseShow = (): Promise<ShowDraft> => podcastFetch('/shows/surprise', jsonBody('POST', {}))

export interface ShuffleHostBody {
  language: string
  slot: HostSlot
  hosts: HostDraft[]
  learner_name: string | null
}

/** A new host for the slot, cast by the server so no name, personality or voice clashes. */
export const shuffleHost = (body: ShuffleHostBody): Promise<HostDraft> =>
  podcastFetch('/hosts/shuffle', jsonBody('POST', body))

export const suggestSubjects = (show: SubjectShow, seriesId: number | null, avoid: string[]): Promise<{ subjects: string[] }> =>
  podcastFetch('/subject-suggestions', jsonBody('POST', { show, series_id: seriesId, avoid }))

export const voiceSampleUrl = (voiceKey: string, name: string): string =>
  `${BASE}/voice-sample?${new URLSearchParams({ voice_key: voiceKey, name })}`

export const listEpisodes = (): Promise<EpisodeSummaryRow[]> => podcastFetch('/episodes')

export const getEpisode = (conversationId: number): Promise<Episode> =>
  podcastFetch(`/episodes/${conversationId}`)

/** A series' hosts and what they remember (010 contracts §5). */
export const getSeries = (seriesId: number): Promise<SeriesDetail> => podcastFetch(`/series/${seriesId}`)

/** Start the hosts catching up on the series' last episodes; with `wait`, hold until they
 * have, or the server's limit passes (010 contracts §8). */
export const catchUpSeriesMemory = (seriesId: number, options: { wait?: boolean } = {}): Promise<CatchUpResult> =>
  podcastFetch(`/series/${seriesId}/memory${options.wait ? '?wait=true' : ''}`, { method: 'POST' })

export interface RecastBody {
  language: string
  learner_name: string | null
  /** The new host's personality, or null to let the server pick one the other host lacks. */
  personality_id: string | null
}

/** Replace one series host for this and later episodes, after the learner confirmed (§6). */
export const recastHost = (seriesId: number, slot: HostSlot, body: RecastBody): Promise<SeriesDetail> =>
  podcastFetch(`/series/${seriesId}/hosts/${slot}/recast`, jsonBody('POST', body))

/** Back to the show's standard settings; past episodes keep theirs (011 contracts §7). */
export const resetSeriesSettings = (seriesId: number): Promise<SeriesDetail> =>
  podcastFetch(`/series/${seriesId}/settings`, { method: 'DELETE' })

/** A guest for one series episode, cast but not stored (011 contracts §8). */
export const castGuest = (seriesId: number, body: GuestBody): Promise<HostDraft> =>
  podcastFetch(`/series/${seriesId}/guest`, jsonBody('POST', body))

/** Start over: forget the series; its episodes stay in Past Chats (§7). */
export const resetSeries = async (seriesId: number): Promise<void> => {
  const res = await fetch(`${BASE}/series/${seriesId}`, { method: 'DELETE' })
  if (!res.ok) throw new Error(await readError(res))
}

/** Mark or unmark a show as a favourite. Null when unfavouriting left nothing to keep (§3). */
export const setFavourite = async (show: ShowDraft, isFavourite: boolean): Promise<ShowListing | null> => {
  const res = await fetch(`${BASE}/favourites`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ show, is_favourite: isFavourite }),
  })
  if (!res.ok) throw new Error(await readError(res))
  return res.status === 204 ? null : ((await res.json()) as ShowListing)
}

/** Remove a kept learner-made show; its episodes stay in Past Chats (FR-024). */
export const removeShow = async (savedShowId: number): Promise<void> => {
  const res = await fetch(`${BASE}/shows/${savedShowId}`, { method: 'DELETE' })
  if (!res.ok) throw new Error(await readError(res))
}

/** Find a new show: three to five fresh suggestions, never one of `avoidTitles` (010 §4). */
export const discoverShows = async (avoidTitles: string[]): Promise<ShowDraft[]> =>
  (await podcastFetch<{ suggestions: ShowDraft[] }>('/shows/discover', jsonBody('POST', { avoid_titles: avoidTitles }))).suggestions

export const getEpisodeSuggestions = (conversationId: number): Promise<{ suggestions: string[] }> =>
  podcastFetch(`/episodes/${conversationId}/suggestions`, { method: 'POST' })

/** FR-043: a tapped Listen line stays revealed for the rest of the episode. */
export const revealLine = async (conversationId: number, messageId: number): Promise<void> => {
  const res = await fetch(`${BASE}/episodes/${conversationId}/lines/${messageId}/reveal`, { method: 'POST' })
  if (!res.ok) throw new Error(await readError(res))
}

/** Get the episode's session ready before the next line. Invisible, so failures are ignored. */
export const warmEpisodeSession = async (conversationId: number): Promise<void> => {
  try {
    await fetch(`${BASE}/episodes/${conversationId}/session`, { method: 'POST' })
  } catch {
    // Deliberately silent: the next line reports any problem with its normal message.
  }
}

// ---------------------------------------------------------------------------
// Line streams (contracts §7)
// ---------------------------------------------------------------------------

export interface LineFrame {
  event: 'line'
  line: EpisodeLine
  turn: Turn
  awaiting: Awaiting
}

/** A streamed host line begins (011 contracts §4). */
export interface LineStartedEvent {
  event: 'line_started'
  stream_id: string
  host_id: number
}

/** One sentence of a streamed host line, with its own audio (011 contracts §4). */
export interface LinePartEvent {
  event: 'line_part'
  stream_id: string
  index: number
  text: string
  audio_url: string | null
}

/** An error frame; a `stream_id` means a streamed line was lost part-way (011 contracts §4). */
export interface EpisodeErrorFrame {
  error: string
  stream_id?: string
}

export interface DoneFrame {
  done: true
  turn: Turn
  awaiting: Awaiting
  can_jump_in?: boolean
  can_pass?: boolean
}

export interface EpisodeStreamHandlers {
  onLine: (frame: LineFrame) => void
  onDone: (frame: DoneFrame) => void
  onError: (message: string) => void
  onUserSaved?: (messageId: number) => void
  onFeedback?: (data: FeedbackFrame) => void
  /** 011: a streamed host line begins, then arrives one sentence at a time. */
  onLineStarted?: (event: LineStartedEvent) => void
  onLinePart?: (event: LinePartEvent) => void
  /** 011: a streamed line failed part-way; what arrived of it must go. */
  onLineLost?: (streamId: string) => void
}

export interface FeedbackFrame {
  message_id: number
  awaiting_retry: boolean
  notes: import('./api').FeedbackNoteData[]
}

export interface LearnerMessageBody {
  content: string
  input_source: 'voice' | 'keyboard'
  transcription_confidence?: number
  /** 012: the learner has seen heard words in the box (FR-008). */
  is_reviewed?: boolean
}

function dispatchError(frame: EpisodeErrorFrame, handlers: EpisodeStreamHandlers): void {
  if (frame.stream_id !== undefined) handlers.onLineLost?.(frame.stream_id)
  handlers.onError(frame.error)
}

function dispatchFrame(frame: Record<string, unknown>, handlers: EpisodeStreamHandlers): void {
  if (frame.error !== undefined) dispatchError(frame as unknown as EpisodeErrorFrame, handlers)
  else if (frame.done) handlers.onDone(frame as unknown as DoneFrame)
  else if (frame.event === 'line_started') handlers.onLineStarted?.(frame as unknown as LineStartedEvent)
  else if (frame.event === 'line_part') handlers.onLinePart?.(frame as unknown as LinePartEvent)
  else if (frame.event === 'line') handlers.onLine(frame as unknown as LineFrame)
  else if (frame.event === 'user_message_saved') handlers.onUserSaved?.(frame.message_id as number)
  else if (frame.event === 'feedback') handlers.onFeedback?.(frame as unknown as FeedbackFrame)
}

function dispatchChunk(lines: string[], handlers: EpisodeStreamHandlers): void {
  for (const line of lines) {
    if (!line.startsWith('data: ')) continue
    try {
      dispatchFrame(JSON.parse(line.slice(6)), handlers)
    } catch {
      // A malformed frame is skipped; the done or error frame still arrives.
    }
  }
}

async function readEpisodeStream(res: Response, handlers: EpisodeStreamHandlers): Promise<void> {
  const reader = res.body?.getReader()
  if (!reader) return handlers.onError('No response body')
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    dispatchChunk(lines, handlers)
  }
}

async function readEpisodeAction(
  path: string,
  handlers: EpisodeStreamHandlers,
  body?: unknown,
): Promise<void> {
  const init: RequestInit = { method: 'POST' }
  if (body !== undefined) Object.assign(init, jsonBody('POST', body), { headers: { 'Content-Type': 'application/json' } })
  const res = await fetch(`${BASE}${path}`, init)
  if (!res.ok) return handlers.onError(await readError(res))
  await readEpisodeStream(res, handlers)
}

const streamEpisodeAction = (path: string, handlers: EpisodeStreamHandlers): Promise<void> =>
  reportingLostConnection(() => readEpisodeAction(path, handlers), handlers.onError)

/** Where one spoken sentence of a streamed line is served (contracts §4). */
export const partAudioUrl = (conversationId: number, streamId: string, index: number): string =>
  `${BASE}/episodes/${conversationId}/parts/${streamId}/${index}`

export const streamEpisodeNext = (conversationId: number, handlers: EpisodeStreamHandlers) =>
  streamEpisodeAction(`/episodes/${conversationId}/next`, handlers)

export const streamEpisodePass = (conversationId: number, handlers: EpisodeStreamHandlers) =>
  streamEpisodeAction(`/episodes/${conversationId}/pass`, handlers)

export const streamEpisodeEnd = (conversationId: number, handlers: EpisodeStreamHandlers) =>
  streamEpisodeAction(`/episodes/${conversationId}/end`, handlers)

export const streamEpisodeMessage = (
  conversationId: number,
  body: LearnerMessageBody,
  handlers: EpisodeStreamHandlers,
) =>
  reportingLostMessage((markSaved) => {
    const onUserSaved = (messageId: number) => {
      markSaved()
      handlers.onUserSaved?.(messageId)
    }
    return readEpisodeAction(`/episodes/${conversationId}/message`, { ...handlers, onUserSaved }, body)
  }, handlers.onError)
