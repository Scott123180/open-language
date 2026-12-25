import { useEffect, useState } from 'react'
import * as api from '../../services/api'
import {
  findOutQuietly,
  findOutWhatWasSaved,
  redoHandlers,
  type RedoTurnScreen,
  type RewritableScreen,
} from './redoTurn'
import { findOutWhetherItArrived } from './savedConversation'
import { firstOutcomeOf, type SendOutcome } from './sendOutcome'
import { failTurn, finishTurn, showToken, type TurnScreen } from './turnScreen'
import { useConversationStart } from './useConversationStart'
import type { RedoScreen } from './useRedo'
import type { ReplyAudio } from './useReplyAudio'
import type { Transcript } from './useTranscript'
import { useTurnProgress, type TurnProgress } from './useTurnProgress'

type RedoTurns = Pick<RedoScreen, 'replace' | 'findOut' | 'findOutQuietly'>

export interface RoleplayTurns extends RedoTurns {
  progress: TurnProgress
  /** Strict corrections wait for the learner to say it again. */
  isAwaitingRetry: boolean
  send: (turn: api.LearnerTurn, outcome: SendOutcome) => void
  /** Changes when a redo has replaced part of the conversation, and is null until its reply ends. */
  revision: number | null
  /** Stops listening to an opening line that is still arriving. */
  stop: () => void
}

const UNCHANGED = 0

/** The turns of a role-play: resuming or opening it, then each message and its reply. */
export function useRoleplayTurns(
  conversationId: number,
  transcript: Transcript,
  audio: ReplyAudio
): RoleplayTurns {
  const progress = useTurnProgress()
  const [isAwaitingRetry, setIsAwaitingRetry] = useState(false)
  const [revision, setRevision] = useState<number | null>(UNCHANGED)
  const isCorrecting = useCorrectionMode(conversationId) !== 'off'
  const screen = { conversationId, transcript, progress, setIsAwaitingRetry, audio, setRevision }
  const stop = useConversationStart(conversationId, screen)
  const actions = turnActions(screen, isCorrecting)
  return { progress, isAwaitingRetry, revision, stop, ...actions }
}

type OutgoingMessage = Omit<api.ChatMessageRequest, 'conversationId'>

function turnActions(
  screen: RewritableScreen,
  isCorrecting: boolean
): Pick<RoleplayTurns, 'send'> & RedoTurns {
  const deliver = messageSender(screen, isCorrecting)
  return {
    send: (turn, outcome) => {
      const handlers = turnHandlers(turn.content, screen, isCorrecting)
      const onUnconfirmed = () => void findOutWhetherItArrived(turn.content, screen, outcome)
      deliver(turn, { ...reporting(handlers, outcome), onUnconfirmed }, outcome)
    },
    replace: (turn, replacesMessageId, outcome) => {
      const redoScreen = redoScreenFor(turn.content, replacesMessageId, screen, isCorrecting)
      const handlers = redoHandlers(replacesMessageId, redoScreen, outcome)
      deliver({ ...turn, replacesMessageId }, handlers, outcome)
    },
    findOut: (replacedId, outcome) => void findOutWhatWasSaved(replacedId, screen, outcome),
    findOutQuietly: (replacedId, onSaved) => void findOutQuietly(replacedId, screen, onSaved),
  }
}

/** One message at a time: another is refused while a reply is on its way. */
const messageSender =
  ({ conversationId, progress }: RewritableScreen, isCorrecting: boolean) =>
  (message: OutgoingMessage, handlers: api.ChatMessageHandlers, outcome: SendOutcome): void => {
    if (progress.isStreaming) return outcome.onRefused()
    progress.begin(isCorrecting ? 'checking' : 'replying')
    void api.streamChatMessage({ conversationId, ...message }, handlers)
  }

function redoScreenFor(
  text: string,
  replacedId: number,
  screen: RewritableScreen,
  isCorrecting: boolean
): RedoTurnScreen {
  return {
    ...screen,
    showFeedback: (feedback) => showFeedback(feedback, screen),
    showNewVersion: (messageId) => {
      screen.transcript.withdrawFrom(replacedId)
      showLearnerMessage(messageId, text, screen, isCorrecting)
    },
  }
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
    onUserSaved: (messageId) => {
      // Not sooner: after a refusal, the learner still has to try again.
      screen.setIsAwaitingRetry(false)
      showLearnerMessage(messageId, text, screen, isCorrecting)
    },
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
