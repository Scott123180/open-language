import { useEffect, useRef, useState } from 'react'

interface UseRecorderResult {
  startRecording: () => Promise<void>
  stopRecording: () => Promise<Blob>
  isRecording: boolean
  error: string | null
}

interface Recording {
  recorder: MediaRecorder
  stream: MediaStream
  chunks: Blob[]
  mimeType: string
}

const DEFAULT_TYPE = 'audio/webm'
const PREFERRED_TYPE = 'audio/webm;codecs=opus'
const CHUNK_MILLISECONDS = 100
const DENIED = 'Microphone access denied'

/** Records the learner's microphone, and lets go of it when the screen closes. */
export function useRecorder(): UseRecorderResult {
  const [isRecording, setIsRecording] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const recording = useRef<Recording | null>(null)
  useEffect(() => () => releaseMicrophone(recording.current), [])

  const startRecording = async () => {
    try {
      recording.current = await beginRecording()
      setIsRecording(true)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : DENIED)
    }
  }
  const stopRecording = () => finishRecording(recording.current, () => setIsRecording(false))
  return { startRecording, stopRecording, isRecording, error }
}

async function beginRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const mimeType = MediaRecorder.isTypeSupported(PREFERRED_TYPE) ? PREFERRED_TYPE : DEFAULT_TYPE
  const recorder = new MediaRecorder(stream, { mimeType })
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data)
  }
  recorder.start(CHUNK_MILLISECONDS)
  return { recorder, stream, chunks, mimeType }
}

/** What was recorded, once the recorder has handed over its last part. */
function finishRecording(recording: Recording | null, onStopped: () => void): Promise<Blob> {
  if (!recording) return Promise.resolve(new Blob([], { type: DEFAULT_TYPE }))
  return new Promise((resolve) => {
    recording.recorder.onstop = () => {
      releaseMicrophone(recording)
      onStopped()
      resolve(new Blob(recording.chunks, { type: recording.mimeType }))
    }
    recording.recorder.stop()
  })
}

function releaseMicrophone(recording: Recording | null): void {
  recording?.stream.getTracks().forEach((track) => track.stop())
}
