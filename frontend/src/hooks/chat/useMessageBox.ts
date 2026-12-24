import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import * as api from '../../services/api'
import {
  EMPTY_BOX,
  edited,
  withHeardText,
  withoutAppText,
  type MessageBox,
} from '../../services/messageBox'
import { useRecorder } from '../useRecorder'
import { useReviewSetting } from '../useReviewSetting'
import type { SendOutcome } from './sendOutcome'

export const MISHEARD_NOTE = 'This may have been misheard. Check it before you send.'
const ARRIVED = 'Your words are in the message box.'
const NOT_UNDERSTOOD = 'Could not understand audio. Please speak clearly and try again.'
const TRANSCRIPTION_FAILED = 'Voice transcription failed'

/** The screen around the box: a role-play, a guided practice or a podcast. */
export interface MessageBoxScreen {
  /** The language to transcribe in: the conversation's, not the setting's (006 FR-009). */
  languageCode: string
  send: (turn: api.LearnerTurn, outcome: SendOutcome) => void
  showError: (message: string) => void
  clearError: () => void
  announce: (text: string) => void
}

export interface MessageBoxControl {
  text: string
  hasHeardText: boolean
  /** The words in the box were heard with low confidence. */
  isUnsure: boolean
  /** Goes up each time the box should take focus. */
  focusRequest: number
  isRecording: boolean
  isTranscribing: boolean
  isMicrophoneDenied: boolean
  setText: (text: string) => void
  submit: () => void
  startRecording: () => Promise<void>
  stopRecording: () => Promise<void>
}

interface WaitingText {
  box: MessageBox
  focusRequest: number
  setText: (text: string) => void
  /** Puts heard words in the box, for the learner to look at. */
  arrive: (heard: api.TranscriptionResult) => void
  dropAppText: () => void
  /** Empties the box, unless it changed since `sent` was sent. */
  forget: (sent: MessageBox) => void
}

/** Typed and heard words wait here until the learner sends them (012 ui-state §1). */
export function useMessageBox(screen: MessageBoxScreen): MessageBoxControl {
  const { box, focusRequest, ...waiting } = useWaitingText(screen.announce)
  const hear = useHeardWords(screen, waiting)
  const spoken = useSpokenInput(screen, hear)
  const submit = () => {
    if (!box.text.trim()) return
    screen.clearError()
    screen.send(turnFrom(box), { onSaved: () => waiting.forget(box), onRefused: () => {} })
  }
  return {
    ...{ text: box.text, hasHeardText: box.heard !== null, isUnsure: box.heard?.isLow ?? false },
    ...{ focusRequest, setText: waiting.setText, submit },
    ...spoken,
  }
}

function useWaitingText(announce: (text: string) => void): WaitingText {
  const [box, setBox] = useState(EMPTY_BOX)
  const [focusRequest, setFocusRequest] = useState(0)
  const arrive = (heard: api.TranscriptionResult) => {
    setBox((current) => withHeardText(current, heard))
    setFocusRequest((count) => count + 1)
    announce(heard.is_low_confidence ? `${ARRIVED} ${MISHEARD_NOTE}` : ARRIVED)
  }
  return {
    ...{ box, focusRequest, arrive },
    setText: (text) => setBox((current) => edited(current, text)),
    dropAppText: () => setBox(withoutAppText),
    forget: (sent) => setBox((current) => (current === sent ? EMPTY_BOX : current)),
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

type Hear = (heard: api.TranscriptionResult) => void

function useSpokenInput(screen: MessageBoxScreen, hear: Hear) {
  const [isTranscribing, setIsTranscribing] = useState(false)
  const { isRecording, isMicrophoneDenied, ...recorder } = useMicrophone()
  // Transcribing takes seconds. By then the screen may have changed, or be gone.
  const latest = useLatestWhileShown({ screen, hear })
  const startRecording = async () => {
    screen.clearError()
    await recorder.startRecording()
  }
  const stopRecording = async () => {
    setIsTranscribing(true)
    try {
      const heard = await transcribe(await recorder.stopRecording(), screen.languageCode)
      latest.current?.hear(heard)
    } catch (e) {
      latest.current?.screen.showError(e instanceof Error ? e.message : TRANSCRIPTION_FAILED)
    }
    setIsTranscribing(false)
  }
  return { isRecording, isTranscribing, isMicrophoneDenied, startRecording, stopRecording }
}

function useMicrophone() {
  const { error, ...recorder } = useRecorder()
  const isMicrophoneDenied = error !== null && /denied|NotAllowed/.test(error)
  return { ...recorder, isMicrophoneDenied }
}

/** The value of the last render, and null once the component is gone. */
function useLatestWhileShown<T>(value: T): MutableRefObject<T | null> {
  const latest = useRef<T | null>(value)
  useEffect(() => {
    latest.current = value
  })
  useEffect(
    () => () => {
      latest.current = null
    },
    []
  )
  return latest
}

async function transcribe(recording: Blob, languageCode: string): Promise<api.TranscriptionResult> {
  const heard = await api.transcribeAudio(recording, languageCode || undefined)
  if (!heard.text.trim()) throw new Error(NOT_UNDERSTOOD)
  return heard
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
