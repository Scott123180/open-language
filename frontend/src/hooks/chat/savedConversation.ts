import * as api from '../../services/api'
import { CONNECTION_LOST, CONNECTION_LOST_UNSENT } from '../../services/connection'
import type { SendOutcome } from './sendOutcome'
import { restoreFeedback, type TurnScreen } from './turnScreen'
import { latestLearnerLine } from './useTranscript'

export interface ConversationScreen extends TurnScreen {
  conversationId: number
}

/** The conversation as the server has it, or null without an answer. Nothing can be sent meanwhile. */
export async function askWhatWasSaved(screen: ConversationScreen): Promise<api.Message[] | null> {
  screen.progress.clearError()
  screen.progress.begin('replying')
  return api.getMessages(screen.conversationId).catch(() => null)
}

export function showConversation(saved: api.Message[], screen: ConversationScreen): void {
  screen.transcript.restore(saved)
  void restoreFeedback(screen.conversationId, screen)
}

/** The message was saved after all. Its reply may have been lost with the connection. */
export function showAsSaved(saved: api.Message[], screen: ConversationScreen): void {
  showConversation(saved, screen)
  const isAnswered = saved[saved.length - 1]?.role === 'assistant'
  if (isAnswered) screen.progress.settle()
  else screen.progress.fail(CONNECTION_LOST)
}

/** After a lost connection on an ordinary message. The screen still shows what was before it. */
export async function findOutWhetherItArrived(
  text: string,
  screen: ConversationScreen,
  outcome: SendOutcome
): Promise<void> {
  const latestBefore = latestLearnerLine(screen.transcript.entries)?.id ?? 0
  const saved = await askWhatWasSaved(screen)
  const isIt = ({ id, role, content }: api.Message) =>
    role === 'user' && id > latestBefore && content === text
  if (saved?.some(isIt)) {
    showAsSaved(saved, screen)
    return outcome.onSaved()
  }
  screen.progress.fail(CONNECTION_LOST_UNSENT)
  outcome.onRefused()
}
