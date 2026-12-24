import { useEffect, useState } from 'react'
import * as api from '../../services/api'
import { firstOutcomeOf, type SendOutcome } from './sendOutcome'
import { failTurn, finishTurn, showToken, type TurnScreen } from './turnScreen'
import { useConversationStart } from './useConversationStart'
import type { Transcript } from './useTranscript'
import { useTurnProgress, type TurnProgress } from './useTurnProgress'

export interface RoleplayTurns {
  progress: TurnProgress
  /** Strict corrections wait for the learner to say it again. */
  isAwaitingRetry: boolean
  send: (turn: api.LearnerTurn, outcome: SendOutcome) => void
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
  const send = (turn: api.LearnerTurn, outcome: SendOutcome) => {
    if (progress.isStreaming) return outcome.onRefused()
    progress.begin(isCorrecting ? 'checking' : 'replying')
    setIsAwaitingRetry(false)
    const handlers = turnHandlers(turn.content, screen, isCorrecting)
    void api.streamChatMessage({ conversationId, ...turn }, reporting(handlers, outcome))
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

function turnHandlers(
  text: string,
  screen: TurnScreen,
  isCorrecting: boolean
): api.ChatMessageHandlers {
  return {
    onUserSaved: (messageId) => showLearnerMessage(messageId, text, screen, isCorrecting),
    onToken: (token) => showToken(token, screen),
    onDone: ({ message_id }) => finishTurn(message_id, screen),
    onError: (message) => failTurn(message, screen),
    onFeedback: (feedback) => showFeedback(feedback, screen),
  }
}

/** Also tells the message box whether the message was saved. */
function reporting(
  handlers: api.ChatMessageHandlers,
  outcome: SendOutcome
): api.ChatMessageHandlers {
  const { onSaved, onRefused } = firstOutcomeOf(outcome)
  return {
    ...handlers,
    onUserSaved: (messageId) => {
      handlers.onUserSaved(messageId)
      onSaved()
    },
    onError: (message) => {
      handlers.onError(message)
      onRefused()
    },
  }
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
