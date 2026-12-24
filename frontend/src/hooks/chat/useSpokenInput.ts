import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import * as api from '../../services/api'
import { useRecorder } from '../useRecorder'
import { useWantedWork } from '../useWantedWork'

const NOT_UNDERSTOOD = 'Could not understand audio. Please speak clearly and try again.'
const TRANSCRIPTION_FAILED = 'Voice transcription failed'

export interface SpokenInputListener {
  /** The language to transcribe in: the conversation's, not the setting's (006 FR-009). */
  languageCode: string
  hear: (heard: api.TranscriptionResult) => void
  showError: (message: string) => void
}

export interface SpokenInput {
  isRecording: boolean
  isTranscribing: boolean
  isMicrophoneDenied: boolean
  startRecording: () => Promise<void>
  stopRecording: () => Promise<void>
  /** Drops a recording, and words that are still being heard. */
  discardSpeech: () => void
}

/** Speech, from the microphone to the words that were heard. */
export function useSpokenInput(listener: SpokenInputListener): SpokenInput {
  const { isRecording, error, startRecording, ...recorder } = useRecorder()
  const { isTranscribing, hearRecording, stopHearing } = useTranscription(listener)
  return {
    ...{ isRecording, isTranscribing, startRecording },
    isMicrophoneDenied: error !== null && /denied|NotAllowed/.test(error),
    stopRecording: () => hearRecording(recorder.stopRecording),
    discardSpeech: () => {
      recorder.cancelRecording()
      stopHearing()
    },
  }
}

function useTranscription(listener: SpokenInputListener) {
  const [isTranscribing, setIsTranscribing] = useState(false)
  // Transcribing takes seconds. By then the screen may have changed.
  const latest = useLatest(listener)
  const work = useWantedWork()
  const hearRecording = async (finish: () => Promise<Blob>) => {
    const isWanted = work.begin()
    setIsTranscribing(true)
    const report = await transcribe(finish, listener.languageCode)
    if (!isWanted()) return
    report(latest.current)
    setIsTranscribing(false)
  }
  const stopHearing = () => {
    work.cancel()
    setIsTranscribing(false)
  }
  return { isTranscribing, hearRecording, stopHearing }
}

function useLatest<T>(value: T): MutableRefObject<T> {
  const latest = useRef(value)
  useEffect(() => {
    latest.current = value
  })
  return latest
}

type Report = (listener: SpokenInputListener) => void

/** What to tell the screen: the words, or why there are none. It never throws. */
async function transcribe(finish: () => Promise<Blob>, languageCode: string): Promise<Report> {
  try {
    const heard = await api.transcribeAudio(await finish(), languageCode || undefined)
    if (!heard.text.trim()) throw new Error(NOT_UNDERSTOOD)
    return ({ hear }) => hear(heard)
  } catch (e) {
    const reason = e instanceof Error ? e.message : TRANSCRIPTION_FAILED
    return ({ showError }) => showError(reason)
  }
}
