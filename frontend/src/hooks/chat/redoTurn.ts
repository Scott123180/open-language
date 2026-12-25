import * as api from '../../services/api'
import { CONNECTION_LOST, CONNECTION_LOST_UNSENT } from '../../services/connection'
import {
  askWhatWasSaved,
  showAsSaved,
  showConversation,
  type ConversationScreen,
} from './savedConversation'
import { finishTurn, showToken } from './turnScreen'
import type { RedoOutcome } from './useRedo'
import { latestLearnerLine } from './useTranscript'

const NOT_SENT = 'Your new version was not sent. It is still in the message box.'
/** The server's words (api §3). The transcript on the screen is out of date then. */
const NOT_LATEST = 'Only your latest message can be redone.'

/** The screen of a conversation that can be rewritten. */
export interface RewritableScreen extends ConversationScreen {
  /** Null while the reply to a new version is on its way, and then a new number (012 FR-022). */
  setRevision: (revision: number | null) => void
}

export interface RedoTurnScreen extends RewritableScreen {
  showFeedback: (feedback: api.FeedbackEventData) => void
  /** Shows the new message, and what stands for its reply. */
  showNewVersion: (messageId: number) => void
}

/** Follows a new version until its reply is complete, or it turns out not to be saved. */
export function redoHandlers(
  replacedId: number,
  screen: RedoTurnScreen,
  outcome: RedoOutcome
): api.ChatMessageHandlers {
  let savedId: number | null = null
  return {
    ...replyHandlers(screen, () => savedId),
    onUserSaved: (messageId) => {
      savedId = messageId
      beginRewriting(messageId, screen)
      outcome.onSaved()
    },
    onError: (message) => {
      if (savedId === null) refuse(message, screen, outcome)
      else failReply(message, savedId, screen)
    },
    onUnconfirmed: () => void findOutWhatWasSaved(replacedId, screen, outcome),
  }
}

function replyHandlers(
  screen: RedoTurnScreen,
  savedId: () => number | null
): Pick<api.ChatMessageHandlers, 'onToken' | 'onFeedback' | 'onDone'> {
  return {
    onToken: (token) => showToken(token, screen),
    onFeedback: screen.showFeedback,
    onDone: ({ message_id, is_superseded }) => {
      finishTurn(message_id, screen)
      screen.setRevision(savedId())
      if (is_superseded) void reload(screen)
    },
  }
}

/** The old exchange is gone on the server: its sound stops first, and then it leaves. */
function beginRewriting(messageId: number, screen: RedoTurnScreen): void {
  screen.audio.stop()
  screen.setRevision(null)
  screen.setIsAwaitingRetry(false)
  screen.showNewVersion(messageId)
}

/** Nothing of the reply was stored, so the part that was shown goes too (012 FR-026). */
function failReply(message: string, savedId: number, screen: RedoTurnScreen): void {
  screen.transcript.dropReply()
  screen.progress.fail(message)
  screen.setRevision(savedId)
}

function refuse(message: string, screen: RedoTurnScreen, outcome: RedoOutcome): void {
  screen.progress.fail(message)
  outcome.onRefused()
  if (message === NOT_LATEST) void reload(screen)
}

async function reload(screen: RewritableScreen): Promise<void> {
  try {
    const saved = await api.getMessages(screen.conversationId)
    forgetOldExchange(saved, screen)
    showConversation(saved, screen)
  } catch {
    // The transcript stays as it was. The next redo is refused again, and reloads it.
  }
}

/** After a lost connection, only the saved conversation can tell (012 ui-state §3). */
export async function findOutWhatWasSaved(
  replacedId: number,
  screen: RewritableScreen,
  outcome: RedoOutcome
): Promise<void> {
  const saved = await askWhatWasSaved(screen)
  if (saved && isGone(replacedId, saved)) {
    showReplaced(saved, screen)
    return outcome.onSaved()
  }
  if (saved) showConversation(saved, screen)
  screen.progress.fail(saved ? NOT_SENT : CONNECTION_LOST_UNSENT)
  outcome.onRefused()
  if (!saved) outcome.onUnknown()
}

/** The same after a Cancel: a new version that was not saved is no news any more. */
export async function findOutQuietly(
  replacedId: number,
  screen: RewritableScreen,
  onSaved: () => void
): Promise<void> {
  const saved = await askWhatWasSaved(screen)
  if (!saved) return screen.progress.fail(CONNECTION_LOST)
  if (isGone(replacedId, saved)) {
    showReplaced(saved, screen)
    return onSaved()
  }
  showConversation(saved, screen)
  screen.progress.settle()
}

/** A redo takes the old message away. A newer message alone does not prove that one was saved. */
const isGone = (replacedId: number, saved: api.Message[]): boolean =>
  !saved.some(({ id }) => id === replacedId)

function showReplaced(saved: api.Message[], screen: RewritableScreen): void {
  forgetOldExchange(saved, screen)
  showAsSaved(saved, screen)
}

/** Its sound stops, and an open Summary is asked for again. */
function forgetOldExchange(saved: api.Message[], screen: RewritableScreen): void {
  screen.audio.stop()
  screen.setRevision(latestLearnerLine(saved)?.id ?? null)
}
