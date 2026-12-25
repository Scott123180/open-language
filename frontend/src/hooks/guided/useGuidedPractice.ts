import { useEffect, useRef, useState } from 'react'
import {
  useConversationLanguage,
  type ConversationLanguage,
} from '../../components/chat/useConversationLanguage'
import type { Conversation } from '../../services/api'
import { phraseSpeech, type GuidedState } from '../../services/guidedApi'
import {
  ENDED_SCREEN,
  guidedScreen,
  justMetMessage,
  type GuidedMoment,
  type GuidedScreen,
  type RetryableRequest,
} from '../../services/guidedScreen'
import { withReturnedText } from '../../services/messageBox'
import { useMessageBox, type MessageBoxControl, type MessageBoxScreen } from '../chat/useMessageBox'
import { useReplyAudio, type ReplyAudio } from '../chat/useReplyAudio'
import { useTranscript, type Transcript } from '../chat/useTranscript'
import { useAnnouncement, type Announcer } from '../useAnnouncement'
import { goOnAsSaid, retryCheck, takeBackAttempt } from './decisionSteps'
import { readStateAgain, tryToSay } from './guidedAttempt'
import type { GuidedSession, SentAttempt } from './guidedSession'
import { bringGoal, bringOpening, bringReply, openPage } from './guidedSteps'
import { openNextHint } from './hintSteps'
import { useGuidedMoment } from './useGuidedMoment'
import { usePresence } from './usePresence'
import { useReturningFocus } from './useReturningFocus'
import { useScreenAnnouncements } from './useScreenAnnouncements'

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
  /** What can be done with an attempt that did not join. */
  tryAgain: () => void
  checkAgain: () => void
  continueAsSaid: () => void
  openHint: () => void
  /** Reads the full phrase aloud. Undefined without a voice for it. */
  listenToPhrase?: () => void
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
  const speech = { announce: announcer.announce, beforeRecording: audio.stop }
  const box = useMessageBox({ languageCode, send, ...speech, ...problem })
  const retry = retryFor(session, useReturningFocus(screen.canSend, box.requestFocus))
  useScreenAnnouncements(screen, announcer)
  const stop = () => [end, audio.stop, box.discard].forEach((act) => act())
  const { error, clearError } = problem
  const chat = { conversationId: conversation.id, transcript: session.transcript }
  const shown = { ...factsOf(moment), ...hintsOf(session, audio), screen, error, clearError }
  const choices = choicesOf(session, box, clearError)
  return { ...chat, ...shown, ...choices, language, audio, announcer, box, retry, stop }
}

/** Why nothing was sent or heard, until it is dismissed. */
function useProblem() {
  const [error, setError] = useState<string | null>(null)
  return { error, showError: setError, clearError: () => setError(null) }
}

const hintsOf = (session: GuidedSession, audio: ReplyAudio) => ({
  openHint: () => void openNextHint(session),
  listenToPhrase: audio.canSpeak ? () => listenToPhrase(session, audio) : undefined,
})

function choicesOf(session: GuidedSession, box: MessageBoxControl, clearError: () => void) {
  const clearingError = (act: () => void) => () => {
    clearError()
    act()
  }
  return {
    tryAgain: clearingError(() => returnWords(box, takeBackAttempt(session))),
    checkAgain: clearingError(() => void retryCheck(session)),
    continueAsSaid: clearingError(() => void goOnAsSaid(session)),
  }
}

function returnWords(box: MessageBoxControl, words: string | null): void {
  if (words === null) return
  box.put(withReturnedText(box.contents, words))
  box.requestFocus()
}

function listenToPhrase({ now, conversationId }: GuidedSession, audio: ReplyAudio): void {
  const goal = now().state?.goal
  if (goal) audio.play(phraseSpeech(conversationId, goal.id))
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
