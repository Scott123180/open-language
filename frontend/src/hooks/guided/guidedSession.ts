import type { MutableRefObject } from 'react'
import * as api from '../../services/api'
import { readGuided, type GuidedState } from '../../services/guidedApi'
import { isOutdated, withAnswer } from '../../services/guidedScreen'
import type { AttemptOutcome } from '../chat/sendOutcome'
import type { Transcript } from '../chat/useTranscript'
import type { GuidedProgress } from './useGuidedMoment'

/** An attempt whose fate the server decides. */
export interface SentAttempt {
  id: string
  /** The learner's latest message when it was sent. A newer one means that it joined. */
  latestBefore: number
  outcome: AttemptOutcome
}

/** What the steps of a guided practice work on. They outlive the render that started them. */
export interface GuidedSession extends Pick<GuidedProgress, 'now' | 'change'> {
  conversationId: number
  transcript: Transcript
  /** The newest message in the transcript. */
  lastShownId: MutableRefObject<number>
  /** An attempt of which it is not known whether it arrived. Its words are back in the box. */
  unsettled: MutableRefObject<SentAttempt | null>
  speak: (messageId: number) => void
  showError: (message: string) => void
  /** False once the learner has left or pressed End Chat: nothing may change then. */
  isOpen: () => boolean
}

/** Applies an answer, unless a newer one came first. The transcript is brought up to date before. */
export async function learn(session: GuidedSession, state: GuidedState): Promise<void> {
  if (isOutdated(state, session.now().state)) return
  const { current: shownId } = session.lastShownId
  // Another request may have been the first to tell that the message joined.
  if (state.joined && state.joined.message_id > shownId) showJoined(session, state.joined)
  else if ((state.last_message_id ?? 0) > shownId) await showSaved(session, state)
  if (isStillNews(session, state)) session.change((moment) => withAnswer(moment, state))
}

/** Loading the transcript takes a moment, in which a newer answer may have been applied. */
const isStillNews = ({ isOpen, now }: GuidedSession, state: GuidedState): boolean =>
  isOpen() && !isOutdated(state, now().state)

/** Reads the state, and returns whether that worked. */
export async function refresh(session: GuidedSession): Promise<boolean> {
  try {
    await learn(session, await readGuided(session.conversationId))
    return true
  } catch {
    return false
  }
}

function showJoined(
  { transcript, lastShownId }: GuidedSession,
  { message_id, content }: NonNullable<GuidedState['joined']>
): void {
  transcript.addLearnerMessage(message_id, content)
  lastShownId.current = message_id
}

async function showSaved(session: GuidedSession, state: GuidedState): Promise<void> {
  const saved = await api.getMessages(session.conversationId)
  // Somebody else may have shown them meanwhile, and a reply may be arriving under them.
  const isShown = session.lastShownId.current >= (state.last_message_id ?? 0)
  if (isShown || !isStillNews(session, state)) return
  session.transcript.restore(saved)
  session.lastShownId.current = saved[saved.length - 1]?.id ?? 0
}
