import { useEffect, useState } from 'react'
import * as api from '../../services/api'
import { failTurn, finishTurn, showToken, type TurnScreen } from './turnScreen'
import { useConversationStart } from './useConversationStart'
import type { Transcript } from './useTranscript'
import { useTurnProgress, type TurnProgress } from './useTurnProgress'

/** What the learner says in one turn, typed or spoken. */
export type LearnerTurn = Omit<api.ChatMessageRequest, 'conversationId'>

export interface RoleplayTurns {
  progress: TurnProgress
  /** Strict corrections wait for the learner to say it again. */
  isAwaitingRetry: boolean
  send: (turn: LearnerTurn) => Promise<void>
  /** Stops listening to an opening line that is still arriving. */
  stop: () => void
}

/** The turns of a role-play: resuming or opening it, then each message and its reply. */
export function useRoleplayTurns(
  conversationId: number,
  transcript: Transcript,
  speak: (messageId: number) => void
): RoleplayTurns {
  const progress = useTurnProgress()
  const [isAwaitingRetry, setIsAwaitingRetry] = useState(false)
  const isCorrecting = useCorrectionMode(conversationId) !== 'off'
  const screen = { transcript, progress, setIsAwaitingRetry, speak }
  const stop = useConversationStart(conversationId, screen)
  const send = async (turn: LearnerTurn) => {
    if (!turn.content.trim() || progress.isStreaming) return
    progress.begin(isCorrecting ? 'checking' : 'replying')
    setIsAwaitingRetry(false)
    await streamTurn(conversationId, turn, screen, isCorrecting)
  }
  return { progress, isAwaitingRetry, send, stop }
}

/** Read again for each conversation: the learner may have changed it in between. */
function useCorrectionMode(conversationId: number): api.CorrectionMode {
  const [mode, setMode] = useState<api.CorrectionMode>('off')
  useEffect(() => {
    api
      .getSettings()
      .then((settings) => setMode(settings.correction_mode))
      .catch(() => {
        // Without settings the chat still works, uncorrected.
      })
  }, [conversationId])
  return mode
}

function streamTurn(
  conversationId: number,
  turn: LearnerTurn,
  screen: TurnScreen,
  isCorrecting: boolean
): Promise<void> {
  return api.streamChatMessage(
    { conversationId, ...turn },
    {
      onUserSaved: (messageId) => showLearnerMessage(messageId, turn.content, screen, isCorrecting),
      onToken: (token) => showToken(token, screen),
      onDone: ({ message_id }) => finishTurn(message_id, screen),
      onError: (message) => failTurn(message, screen),
      onFeedback: (feedback) => showFeedback(feedback, screen),
    }
  )
}

/**
 * Off shows the waiting bubble at once (003 SC-002). Gentle and Strict leave it to the first
 * token, so a flagged Strict turn never shows a phantom bubble (003 R11).
 */
function showLearnerMessage(
  messageId: number,
  text: string,
  { transcript }: TurnScreen,
  isCorrecting: boolean
): void {
  transcript.addLearnerMessage(messageId, text)
  if (!isCorrecting) transcript.addWaitingReply()
}

function showFeedback(data: api.FeedbackEventData, screen: TurnScreen): void {
  screen.transcript.setNotes(data.message_id, data.notes)
  if (data.awaiting_retry) screen.setIsAwaitingRetry(true)
}
