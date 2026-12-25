import { useState } from 'react'
import * as api from '../../services/api'
import {
  EMPTY_BOX,
  edited,
  onlyAppText,
  withHeardText,
  withoutAppText,
  type MessageBox,
} from '../../services/messageBox'
import { useReviewSetting } from '../useReviewSetting'
import type { AttemptOutcome } from './sendOutcome'
import { useSpokenInput, type SpokenInput } from './useSpokenInput'

export const MISHEARD_NOTE = 'This may have been misheard. Check it before you send.'
const ARRIVED = 'Your words are in the message box.'

/** The screen around the box: a role-play, a guided practice or a podcast. */
export interface MessageBoxScreen {
  /** The language to transcribe in: the conversation's, not the setting's (006 FR-009). */
  languageCode: string
  send: (turn: api.LearnerTurn, outcome: AttemptOutcome) => void
  showError: (message: string) => void
  clearError: () => void
  announce: (text: string) => void
  /** Stops what is read aloud, which the microphone would hear. */
  beforeRecording?: () => void
}

export interface MessageBoxControl extends SpokenInput {
  /** All of the box, to be set aside and put back (012 FR-017). */
  contents: MessageBox
  /** Fills the box, and drops a recording and words that are still being heard. */
  put: (contents: MessageBox) => void
  requestFocus: () => void
  /** Takes out text that was used, unless the learner has changed it since. */
  takeOut: (text: string) => void
  text: string
  /** The app put words in the box: heard ones, or a message that came back to be said again. */
  hasAppText: boolean
  /** The words in the box were heard with low confidence. */
  isUnsure: boolean
  /** Words arrived, and the box has not had focus since. */
  isFocusWanted: boolean
  markFocused: () => void
  setText: (text: string) => void
  submit: () => void
  /** Drops everything: the text, a recording, and words that are still being heard. */
  discard: () => void
}

type BoxChange = (box: MessageBox) => MessageBox

interface ReturnableBox {
  box: MessageBox
  change: (next: BoxChange) => void
  /** Puts sent words back, so that `takeBack` can undo it until the next change. */
  giveBack: (next: BoxChange) => void
  takeBack: () => void
}

interface WaitingText extends Omit<ReturnableBox, 'change'> {
  isFocusWanted: boolean
  markFocused: () => void
  setText: (text: string) => void
  /** Puts heard words in the box, for the learner to look at. */
  arrive: (heard: api.TranscriptionResult) => void
  returnHeard: (heard: api.TranscriptionResult) => void
  dropAppText: () => void
  /** Takes out what was sent. Words that were heard since then stay. */
  forget: (sent: MessageBox) => void
  takeOut: (text: string) => void
  fill: (contents: MessageBox) => void
  requestFocus: () => void
}

/** Typed and heard words wait here until the learner sends them (012 ui-state §1). */
export function useMessageBox(screen: MessageBoxScreen): MessageBoxControl {
  const waiting = useWaitingText(screen.announce)
  const { box, isFocusWanted, markFocused, setText, requestFocus, takeOut } = waiting
  const hear = useHeardWords(screen, waiting)
  const { startRecording, ...spoken } = useSpokenInput({ ...screen, hear })
  const put = (contents: MessageBox) => {
    waiting.fill(contents)
    spoken.discardSpeech()
  }
  return {
    ...{ text: box.text, hasAppText: box.join !== null, isUnsure: box.heard?.isLow ?? false },
    ...{ contents: box, isFocusWanted, markFocused, requestFocus, setText, takeOut },
    ...{ ...spoken, startRecording: preparing(screen, startRecording) },
    ...{ put, discard: () => put(EMPTY_BOX) },
    submit: () => sendBox(box, screen, waiting),
  }
}

const preparing =
  ({ clearError, beforeRecording }: MessageBoxScreen, act: () => Promise<void>) =>
  () => {
    clearError()
    beforeRecording?.()
    return act()
  }

function sendBox(box: MessageBox, screen: MessageBoxScreen, waiting: WaitingText): void {
  if (!box.text.trim()) return
  screen.clearError()
  screen.send(turnFrom(box), {
    onSaved: () => waiting.forget(box),
    onRefused: () => {},
    onReturned: () => waiting.giveBack(() => box),
    onFound: waiting.takeBack,
  })
}

function useWaitingText(announce: (text: string) => void): WaitingText {
  const { box, change, giveBack, takeBack } = useReturnableBox()
  const focus = useFocusWish()
  const showHeard = (put: (next: BoxChange) => void) => (heard: api.TranscriptionResult) => {
    put((current) => withHeardText(current, heard))
    focus.requestFocus()
    announce(heard.is_low_confidence ? `${ARRIVED} ${MISHEARD_NOTE}` : ARRIVED)
  }
  const fill = (contents: MessageBox) => {
    change(() => contents)
    focus.markFocused()
  }
  return {
    ...{ box, ...focus, fill, giveBack, takeBack },
    ...{ arrive: showHeard(change), returnHeard: showHeard(giveBack) },
    ...changesOf(change),
  }
}

const changesOf = (change: ReturnableBox['change']) => ({
  setText: (text: string) => change((current) => edited(current, text)),
  dropAppText: () => change(withoutAppText),
  takeOut: (text: string) => change((now) => (now.text.trim() === text ? EMPTY_BOX : now)),
  forget: (sent: MessageBox) => change((now) => (now === sent ? EMPTY_BOX : onlyAppText(now))),
})

/** The box, and what it held before sent words came back to it. */
function useReturnableBox(): ReturnableBox {
  const [{ box }, setWaiting] = useState<{ box: MessageBox; beforeReturn: MessageBox | null }>({
    box: EMPTY_BOX,
    beforeReturn: null,
  })
  return {
    box,
    change: (next) => setWaiting((now) => ({ box: next(now.box), beforeReturn: null })),
    giveBack: (next) => setWaiting((now) => ({ box: next(now.box), beforeReturn: now.box })),
    takeBack: () =>
      setWaiting(({ box, beforeReturn }) => ({ box: beforeReturn ?? box, beforeReturn: null })),
  }
}

function useFocusWish() {
  const [isFocusWanted, setIsFocusWanted] = useState(false)
  return {
    isFocusWanted,
    markFocused: () => setIsFocusWanted(false),
    requestFocus: () => setIsFocusWanted(true),
  }
}

type WaitingWords = Pick<WaitingText, 'arrive' | 'returnHeard' | 'dropAppText' | 'takeBack'>

/** With review on, heard words wait. With review off, they are sent at once, and alone (FR-010). */
function useHeardWords(screen: MessageBoxScreen, waiting: WaitingWords) {
  const isReviewOn = useReviewSetting()
  return (heard: api.TranscriptionResult) => {
    if (isReviewOn) return waiting.arrive(heard)
    waiting.dropAppText()
    screen.send(unreviewedTurn(heard), {
      onSaved: () => {},
      onRefused: () => waiting.arrive(heard),
      onReturned: () => waiting.returnHeard(heard),
      onFound: waiting.takeBack,
    })
  }
}

function turnFrom({ text, heard }: MessageBox): api.LearnerTurn {
  const content = text.trim()
  if (!heard) return { content, inputSource: 'keyboard' }
  return { ...spokenTurn(content, heard.confidence), isReviewed: true }
}

const unreviewedTurn = ({ text, confidence }: api.TranscriptionResult): api.LearnerTurn =>
  spokenTurn(text.trim(), confidence)

/** 0.0 is a real confidence (hallucination on silence), so only null is left out. */
const spokenTurn = (content: string, confidence: number | null): api.LearnerTurn => ({
  content,
  inputSource: 'voice',
  transcriptionConfidence: confidence ?? undefined,
})
