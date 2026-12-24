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
import type { SendOutcome } from './sendOutcome'
import { useSpokenInput, type SpokenInput } from './useSpokenInput'

export const MISHEARD_NOTE = 'This may have been misheard. Check it before you send.'
const ARRIVED = 'Your words are in the message box.'

/** The screen around the box: a role-play, a guided practice or a podcast. */
export interface MessageBoxScreen {
  /** The language to transcribe in: the conversation's, not the setting's (006 FR-009). */
  languageCode: string
  send: (turn: api.LearnerTurn, outcome: SendOutcome) => void
  showError: (message: string) => void
  clearError: () => void
  announce: (text: string) => void
}

export interface MessageBoxControl extends Omit<SpokenInput, 'discardSpeech'> {
  text: string
  hasHeardText: boolean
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

interface WaitingText {
  box: MessageBox
  isFocusWanted: boolean
  markFocused: () => void
  setText: (text: string) => void
  /** Puts heard words in the box, for the learner to look at. */
  arrive: (heard: api.TranscriptionResult) => void
  dropAppText: () => void
  /** Takes out what was sent. Words that were heard since then stay. */
  forget: (sent: MessageBox) => void
  clear: () => void
}

/** Typed and heard words wait here until the learner sends them (012 ui-state §1). */
export function useMessageBox(screen: MessageBoxScreen): MessageBoxControl {
  const { box, isFocusWanted, markFocused, setText, ...waiting } = useWaitingText(screen.announce)
  const hear = useHeardWords(screen, waiting)
  const { discardSpeech, startRecording, ...spoken } = useSpokenInput({ ...screen, hear })
  const clearingError = (act: () => Promise<void>) => () => {
    screen.clearError()
    return act()
  }
  const discard = () => {
    waiting.clear()
    discardSpeech()
  }
  return {
    ...{ text: box.text, hasHeardText: box.heard !== null, isUnsure: box.heard?.isLow ?? false },
    ...{ isFocusWanted, markFocused, setText, discard },
    ...{ ...spoken, startRecording: clearingError(startRecording) },
    submit: () => sendBox(box, screen, waiting.forget),
  }
}

function sendBox(box: MessageBox, screen: MessageBoxScreen, forget: WaitingText['forget']): void {
  if (!box.text.trim()) return
  screen.clearError()
  screen.send(turnFrom(box), { onSaved: () => forget(box), onRefused: () => {} })
}

function useWaitingText(announce: (text: string) => void): WaitingText {
  const [box, setBox] = useState(EMPTY_BOX)
  const [isFocusWanted, setIsFocusWanted] = useState(false)
  const arrive = (heard: api.TranscriptionResult) => {
    setBox((current) => withHeardText(current, heard))
    setIsFocusWanted(true)
    announce(heard.is_low_confidence ? `${ARRIVED} ${MISHEARD_NOTE}` : ARRIVED)
  }
  const clear = () => {
    setBox(EMPTY_BOX)
    setIsFocusWanted(false)
  }
  return {
    ...{ box, isFocusWanted, arrive, clear },
    markFocused: () => setIsFocusWanted(false),
    setText: (text) => setBox((current) => edited(current, text)),
    dropAppText: () => setBox(withoutAppText),
    forget: (sent) => setBox((now) => (now === sent ? EMPTY_BOX : onlyAppText(now))),
  }
}

type WaitingWords = Pick<WaitingText, 'arrive' | 'dropAppText'>

/** With review on, heard words wait. With review off, they are sent at once, and alone (FR-010). */
function useHeardWords(screen: MessageBoxScreen, { arrive, dropAppText }: WaitingWords) {
  const isReviewOn = useReviewSetting()
  return (heard: api.TranscriptionResult) => {
    if (isReviewOn) return arrive(heard)
    dropAppText()
    screen.send(unreviewedTurn(heard), { onSaved: () => {}, onRefused: () => arrive(heard) })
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
