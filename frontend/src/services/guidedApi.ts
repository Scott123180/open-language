import type { LearnerTurn, ReplyEnd } from './api'
import { readFrames, type Frame } from './eventStream'

/** What the saved conversation waits for (012 data-model §6). */
export type NextStep = 'open' | 'check' | 'decide' | 'reply' | 'goal' | 'answer' | 'none'

export interface GuidedGoal {
  id: number
  text: string
  hints_opened: number
  /** Only what the learner has opened. */
  hints: {
    words: { word: string; meaning: string }[]
    start: string | null
    phrase: string | null
  }
}

/** What the learner said that is not part of the conversation yet. */
export interface GuidedAttempt {
  attempt_id: string
  content: string
  state: 'checking' | 'missed' | 'native' | 'failed'
  feedback: string | null
  /** Ranges of characters in the goal's text. */
  marks: { start: number; end: number }[]
  replaces_message_id: number | null
}

/** What every guided request answers with (012 api §4). */
export interface GuidedState {
  next_step: NextStep
  goal: GuidedGoal | null
  answered_goal: GuidedGoal | null
  attempt: GuidedAttempt | null
  /** By message id. */
  outcomes: Record<number, 'met' | 'continued'>
  latest_learner_message_id: number | null
  last_message_id: number | null
  state_number: number
  round: number
  /** Only in the answer to the request that added this message. */
  joined: { message_id: number; content: string; withdrawn_message_ids: number[] } | null
}

export interface AttemptRequest {
  attempt_id: string
  round: number
  content: string
  input_source: LearnerTurn['inputSource']
  transcription_confidence?: number
  is_reviewed?: boolean
  /** Set in a redo. */
  replaces_message_id?: number
}

/** The server answered, and said no. Any other error is a lost connection. */
export class RefusedError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}

/** The provider failed while it made a partner line. The message is its own. */
export class LineFailedError extends Error {}

const ATTEMPT_ID_BYTES = 16

/** Not `crypto.randomUUID`: browsers have that only on HTTPS and localhost. */
function newAttemptId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ATTEMPT_ID_BYTES))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export const attemptFrom = (
  turn: LearnerTurn,
  round: number,
  replacedId?: number
): AttemptRequest => ({
  attempt_id: newAttemptId(),
  round,
  content: turn.content,
  input_source: turn.inputSource,
  transcription_confidence: turn.transcriptionConfidence,
  is_reviewed: turn.isReviewed,
  replaces_message_id: replacedId,
})

/** Once, when the page opens. */
export const resumeGuided = (conversationId: number): Promise<GuidedState> =>
  askGuided(`${conversationId}/resume`, { method: 'POST' })

export const readGuided = (conversationId: number): Promise<GuidedState> =>
  askGuided(`${conversationId}`, { method: 'GET' })

/** Makes the goal for the partner's last line, or returns the one it has. */
export const prepareGoal = (conversationId: number): Promise<GuidedState> =>
  askGuided(`${conversationId}/goal`, { method: 'POST' })

/** Something else: another goal for the same line. */
export const swapGoal = (conversationId: number, goalId: number): Promise<GuidedState> =>
  askGuided(`${conversationId}/goal/swap`, {
    method: 'POST',
    body: JSON.stringify({ goal_id: goalId }),
  })

/** Opens the goal's hints up to this number, from 1 to 3. */
export const openHints = (
  conversationId: number,
  goalId: number,
  opened: number
): Promise<GuidedState> =>
  askGuided(`${conversationId}/goals/${goalId}/hints`, {
    method: 'POST',
    body: JSON.stringify({ opened }),
  })

/** Where the full phrase can be heard, once the third hint is open. */
export const phraseSpeech = (conversationId: number, goalId: number): string =>
  `/api/guided/${conversationId}/goals/${goalId}/speech`

/** Answers when the attempt has been checked. */
export const sendAttempt = (
  conversationId: number,
  attempt: AttemptRequest
): Promise<GuidedState> =>
  askGuided(`${conversationId}/attempts`, { method: 'POST', body: JSON.stringify(attempt) })

/** Retry after a check that failed. Answers when the attempt has been checked. */
export const checkAgain = (conversationId: number, attemptId: string): Promise<GuidedState> =>
  askGuided(`${conversationId}/attempts/${attemptId}/check`, { method: 'POST' })

/** The attempt joins as it was said. */
export const continueAsSaid = (conversationId: number, attemptId: string): Promise<GuidedState> =>
  askGuided(`${conversationId}/attempts/${attemptId}/continue`, { method: 'POST' })

export const dropAttempt = (conversationId: number, attemptId: string): Promise<GuidedState> =>
  askGuided(`${conversationId}/attempts/${attemptId}`, { method: 'DELETE' })

/** Streams the opening line, or the answer to what the learner said. */
export async function streamPartnerLine(
  conversationId: number,
  line: 'open' | 'reply',
  onToken: (token: string) => void
): Promise<ReplyEnd> {
  const response = await fetch(`/api/chat/${conversationId}/${line}`, { method: 'POST' })
  await throwIfRefused(response)
  let end: Frame = {}
  await readFrames(response.body!, (frame) => {
    if (frame.token !== undefined) onToken(frame.token as string)
    else end = frame
  })
  if (end.error !== undefined) throw new LineFailedError(end.error as string)
  return end as unknown as ReplyEnd
}

async function askGuided(path: string, init: RequestInit): Promise<GuidedState> {
  const headers = { 'Content-Type': 'application/json' }
  const response = await fetch(`/api/guided/${path}`, { ...init, headers })
  await throwIfRefused(response)
  return response.json()
}

async function throwIfRefused(response: Response): Promise<void> {
  if (response.ok) return
  const { detail } = await response.json().catch(() => ({}))
  const reason = typeof detail === 'string' ? detail : `HTTP ${response.status}`
  throw new RefusedError(response.status, reason)
}
