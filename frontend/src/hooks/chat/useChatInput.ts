import { useState } from 'react'
import * as api from '../../services/api'
import { useRecorder } from '../useRecorder'
import type { LearnerTurn, RoleplayTurns } from './useRoleplayTurns'

const NOT_UNDERSTOOD = 'Could not understand audio. Please try again.'
const TRANSCRIPTION_FAILED = 'Voice transcription failed'

export interface ChatInput {
  text: string
  setText: (text: string) => void
  submit: () => Promise<void>
  isRecording: boolean
  /** True from Stop until the heard words are sent and answered. */
  isProcessing: boolean
  isMicrophoneDenied: boolean
  startRecording: () => Promise<void>
  stopRecording: () => Promise<void>
}

/** Typed or spoken input. Speech is transcribed in the conversation's language (006 FR-009). */
export function useChatInput(languageCode: string, turns: RoleplayTurns): ChatInput {
  const [text, setText] = useState('')
  const submit = async () => {
    const typed = text.trim()
    if (!typed) return
    setText('')
    await turns.send({ content: typed, inputSource: 'keyboard' })
  }
  return { text, setText, submit, ...useSpokenInput(languageCode, turns) }
}

function useSpokenInput(languageCode: string, turns: RoleplayTurns) {
  const [isProcessing, setIsProcessing] = useState(false)
  const recorder = useRecorder()
  const startRecording = async () => {
    turns.progress.clearError()
    await recorder.startRecording()
  }
  const stopRecording = async () => {
    setIsProcessing(true)
    await sendRecording(recorder.stopRecording, languageCode, turns)
    setIsProcessing(false)
  }
  const { isRecording, error } = recorder
  const isMicrophoneDenied = isDenied(error)
  return { isRecording, isProcessing, isMicrophoneDenied, startRecording, stopRecording }
}

/** Sends what was heard, or shows why nothing was: it never throws. */
async function sendRecording(
  stop: () => Promise<Blob>,
  languageCode: string,
  { send, progress }: RoleplayTurns
): Promise<void> {
  try {
    await send(await transcribe(await stop(), languageCode))
  } catch (e) {
    progress.showError(e instanceof Error ? e.message : TRANSCRIPTION_FAILED)
  }
}

async function transcribe(recording: Blob, languageCode: string): Promise<LearnerTurn> {
  const { text, confidence } = await api.transcribeAudio(recording, languageCode || undefined)
  if (!text.trim()) throw new Error(NOT_UNDERSTOOD)
  // 0.0 is a real confidence (hallucination-on-silence), so test for null.
  return {
    content: text.trim(),
    inputSource: 'voice',
    transcriptionConfidence: confidence ?? undefined,
  }
}

const isDenied = (error: string | null): boolean =>
  error !== null && (error.includes('denied') || error.includes('NotAllowed'))
