import * as api from '../../services/api'
import type { ReplyAudio } from './useReplyAudio'
import type { Transcript } from './useTranscript'
import type { TurnProgress } from './useTurnProgress'

/** What a turn changes on the screen, whether it is the opening line or an answer. */
export interface TurnScreen {
  transcript: Transcript
  progress: TurnProgress
  setIsAwaitingRetry: (isAwaitingRetry: boolean) => void
  audio: Pick<ReplyAudio, 'speak' | 'stop'>
}

export function showToken(token: string, { transcript, progress }: TurnScreen): void {
  progress.markReplying()
  transcript.appendToken(token)
}

export function finishTurn(
  messageId: number | null,
  { transcript, progress, audio }: TurnScreen
): void {
  progress.settle()
  // A flagged Strict turn has no reply, and one that came too late was not stored.
  if (messageId == null) return transcript.dropReply()
  transcript.finishReply(messageId)
  audio.speak(messageId)
}

export function failTurn(message: string, { transcript, progress }: TurnScreen): void {
  transcript.dropEmptyReply()
  progress.fail(message)
}

export async function restoreFeedback(conversationId: number, screen: TurnScreen): Promise<void> {
  try {
    const saved = await api.getConversationFeedback(conversationId)
    screen.transcript.restoreNotes(saved.feedback)
    screen.setIsAwaitingRetry(saved.awaiting_retry)
  } catch {
    // Feedback is added context; a transcript without it is still usable.
  }
}
