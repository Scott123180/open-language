import type { Transcript } from './useTranscript'
import type { TurnProgress } from './useTurnProgress'

/** What a turn changes on the screen, whether it is the opening line or an answer. */
export interface TurnScreen {
  transcript: Transcript
  progress: TurnProgress
  setIsAwaitingRetry: (isAwaitingRetry: boolean) => void
  speak: (messageId: number) => void
}

export function showToken(token: string, { transcript, progress }: TurnScreen): void {
  progress.markReplying()
  transcript.appendToken(token)
}

export function finishTurn(
  messageId: number | null,
  { transcript, progress, speak }: TurnScreen
): void {
  progress.settle()
  // A flagged Strict turn has no reply: no bubble to finish, nothing to speak.
  if (messageId == null) return
  transcript.finishReply(messageId)
  speak(messageId)
}

export function failTurn(message: string, { transcript, progress }: TurnScreen): void {
  transcript.dropEmptyReply()
  progress.fail(message)
}
