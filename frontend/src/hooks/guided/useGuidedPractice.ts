import { useEffect, useRef, useState } from 'react'
import {
  useConversationLanguage,
  type ConversationLanguage,
} from '../../components/chat/useConversationLanguage'
import type { Conversation } from '../../services/api'
import type { GuidedState } from '../../services/guidedApi'
import {
  cardText,
  ENDED_SCREEN,
  guidedScreen,
  justMetMessage,
  type GuidedCard,
  type GuidedMoment,
  type GuidedScreen,
  type RetryableRequest,
} from '../../services/guidedScreen'
import { useMessageBox, type MessageBoxControl, type MessageBoxScreen } from '../chat/useMessageBox'
import { useReplyAudio, type ReplyAudio } from '../chat/useReplyAudio'
import { useTranscript, type Transcript } from '../chat/useTranscript'
import { useAnnouncement, type Announcer } from '../useAnnouncement'
import { readStateAgain, tryToSay } from './guidedAttempt'
import type { GuidedSession, SentAttempt } from './guidedSession'
import { bringGoal, bringOpening, bringReply, openPage } from './guidedSteps'
import { useGuidedMoment } from './useGuidedMoment'
import { usePresence } from './usePresence'
import { useReturningFocus } from './useReturningFocus'

export interface GuidedPractice {
  conversationId: number
  language: ConversationLanguage
  audio: ReplyAudio
  transcript: Transcript
  announcer: Announcer
  box: MessageBoxControl
  screen: GuidedScreen
  /** The page is still being loaded. */
  isConnecting: boolean
  /** How each learner message came to join. */
  outcomes: GuidedState['outcomes']
  /** The one that did so a moment ago, by meeting its goal. */
  justMetId: number | null
  /** Why nothing was sent or heard. */
  error: string | null
  clearError: () => void
  retry: (request: RetryableRequest) => void
  /** End Chat: drops what is still going on, at once. */
  stop: () => void
}

const RETRIES: Record<RetryableRequest, (session: GuidedSession) => Promise<void>> = {
  resume: openPage,
  opening: bringOpening,
  reply: bringReply,
  goal: bringGoal,
  state: readStateAgain,
}

/** Everything a guided practice shows and does. The server says what comes next. */
export function useGuidedPractice(conversation: Conversation): GuidedPractice {
  const language = useConversationLanguage(conversation)
  const audio = useReplyAudio(language.isVoiceInstalled)
  const announcer = useAnnouncement()
  const problem = useProblem()
  const { session, moment, isEnded, end } = useSession(conversation.id, audio, problem.showError)
  const screen = isEnded ? ENDED_SCREEN : guidedScreen(moment)
  const send: MessageBoxScreen['send'] = (...sent) => void tryToSay(session, ...sent)
  const { targetCode: languageCode } = language
  const box = useMessageBox({ languageCode, send, announce: announcer.announce, ...problem })
  const retry = retryFor(session, useReturningFocus(screen.canSend, box.requestFocus))
  useCardAnnouncement(screen.card, announcer)
  const stop = () => [end, audio.stop, box.discard].forEach((act) => act())
  const { error, clearError } = problem
  const chat = { conversationId: conversation.id, transcript: session.transcript }
  const shown = { ...factsOf(moment), screen, error, clearError }
  return { ...chat, ...shown, language, audio, announcer, box, retry, stop }
}

/** Why nothing was sent or heard, until it is dismissed. */
function useProblem() {
  const [error, setError] = useState<string | null>(null)
  return { error, showError: setError, clearError: () => setError(null) }
}

function retryFor(session: GuidedSession, expectFocusLoss: () => void) {
  return (request: RetryableRequest) => {
    expectFocusLoss()
    void RETRIES[request](session)
  }
}

const factsOf = (moment: GuidedMoment) => ({
  isConnecting: moment.state === null && moment.running.includes('resume'),
  outcomes: moment.state?.outcomes ?? {},
  justMetId: justMetMessage(moment),
})

/** The one conversation of this screen, opened once. */
function useSession(
  conversationId: number,
  audio: ReplyAudio,
  showError: (message: string) => void
) {
  const transcript = useTranscript()
  const { moment, now, change } = useGuidedMoment()
  const { isEnded, isOpen, end } = usePresence()
  const lastShownId = useRef(0)
  const unsettled = useRef<SentAttempt | null>(null)
  const hasStarted = useRef(false)
  const kept = { lastShownId, unsettled, transcript, now, change, isOpen }
  const session = { ...kept, conversationId, speak: audio.speak, showError }
  useEffect(() => {
    if (hasStarted.current) return
    hasStarted.current = true
    void openPage(session)
    // Once: another conversation gets a screen of its own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return { session, moment, isEnded, end }
}

/** The screen's live region says what the card now shows (012 ui-state §6). */
function useCardAnnouncement(card: GuidedCard | null, { announce }: Announcer): void {
  const text = card && cardText(card)
  useEffect(() => {
    if (text) announce(text)
  }, [text, announce])
}
