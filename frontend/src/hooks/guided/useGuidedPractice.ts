import { useState } from 'react'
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
import { goalToAnswer, summaryRevision } from '../../services/guidedRedo'
import { withReturnedText } from '../../services/messageBox'
import { useMessageBox, type MessageBoxControl, type MessageBoxScreen } from '../chat/useMessageBox'
import { useReplyAudio, type ReplyAudio } from '../chat/useReplyAudio'
import type { Transcript } from '../chat/useTranscript'
import { useAnnouncement, type Announcer } from '../useAnnouncement'
import type { SummaryRevision } from '../useConversationSummary'
import { goOnAsSaid, retryCheck, takeBackAttempt } from './decisionSteps'
import { readStateAgain, tryToSay } from './guidedAttempt'
import type { GuidedSession } from './guidedSession'
import { bringGoal, bringOpening, bringReply, openPage } from './guidedSteps'
import { openNextHint } from './hintSteps'
import { findAnotherGoal } from './swapSteps'
import { isRedoOffered, useGuidedRedo, type GuidedRedo } from './useGuidedRedo'
import { useGuidedSession } from './useGuidedSession'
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
  /** Another goal for the same partner line. */
  findSomethingElse: () => void
  redo: GuidedRedo
  isRedoOffered: boolean
  summaryRevision: SummaryRevision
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
  const opened = useGuidedSession(conversation.id, audio, problem.showError)
  const { session, moment } = opened
  const screen = opened.isEnded ? ENDED_SCREEN : guidedScreen(moment)
  const { announce } = announcer
  const around = { ...problem, announce, beforeRecording: audio.stop }
  const box = useAnswerBox(session, language.targetCode, around)
  const retry = retryFor(session, useReturningFocus(screen, box.requestFocus))
  const redo = useGuidedRedo(session, screen.isRedoing, { ...around, box })
  useScreenAnnouncements(screen, announcer)
  const stop = () => [opened.end, audio.stop, box.discard].forEach((act) => act())
  const canRedo = isRedoOffered(session, moment, screen, box)
  const shown = { ...factsOf(session, moment), ...problem, screen, isRedoOffered: canRedo }
  const acts = { ...hintsOf(session, audio), ...choicesOf(session, box, problem.clearError) }
  return { ...shown, ...acts, retry, stop, language, audio, announcer, box, redo }
}

const useAnswerBox = (
  session: GuidedSession,
  languageCode: string,
  screen: Omit<MessageBoxScreen, 'send' | 'languageCode'>
): MessageBoxControl =>
  useMessageBox({
    ...{ ...screen, languageCode },
    send: (turn, outcome) => void tryToSay(session, turn, outcome),
  })

/** Why nothing was sent or heard, until it is dismissed. */
function useProblem() {
  const [error, setError] = useState<string | null>(null)
  return { error, showError: setError, clearError: () => setError(null) }
}

const hintsOf = (session: GuidedSession, audio: ReplyAudio) => ({
  openHint: () => void openNextHint(session),
  findSomethingElse: () => void findAnotherGoal(session),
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
  const goal = goalToAnswer(now())
  if (goal) audio.play(phraseSpeech(conversationId, goal.id))
}

function retryFor(session: GuidedSession, expectFocusLoss: () => void) {
  return (request: RetryableRequest) => {
    expectFocusLoss()
    void RETRIES[request](session)
  }
}

const factsOf = ({ conversationId, transcript }: GuidedSession, moment: GuidedMoment) => ({
  ...{ conversationId, transcript },
  isConnecting: moment.state === null && moment.running.includes('resume'),
  outcomes: moment.state?.outcomes ?? {},
  justMetId: justMetMessage(moment),
  summaryRevision: summaryRevision(moment),
})
