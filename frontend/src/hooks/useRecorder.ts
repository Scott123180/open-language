import { useEffect, useRef, useState } from 'react'
import { useWantedWork } from './useWantedWork'

interface UseRecorderResult {
  startRecording: () => Promise<void>
  stopRecording: () => Promise<Blob>
  /** Lets go of the microphone, and of what was recorded. */
  cancelRecording: () => void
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

interface RecorderStatus {
  isRecording: boolean
  error: string | null
}

const IDLE: RecorderStatus = { isRecording: false, error: null }
const RECORDING: RecorderStatus = { isRecording: true, error: null }

/** Records the learner's microphone, and lets go of it when the screen closes. */
export function useRecorder(): UseRecorderResult {
  const [status, setStatus] = useState(IDLE)
  const recording = useRef<Recording | null>(null)
  const permission = useWantedWork()
  const markStopped = () => setStatus((current) => ({ ...current, isRecording: false }))
  useEffect(() => () => releaseMicrophone(recording.current?.stream), [])

  const startRecording = async () => {
    const keep = (started: Recording) => (recording.current = started)
    const reached = await beginRecording(permission.begin(), keep)
    if (reached) setStatus(reached)
  }
  const stopRecording = () => finishRecording(recording.current, markStopped)
  const cancelRecording = () => {
    permission.cancel()
    releaseMicrophone(recording.current?.stream)
    markStopped()
  }
  return { ...status, startRecording, stopRecording, cancelRecording }
}

/** Null when the learner left or cancelled while the browser asked for permission. */
async function beginRecording(
  isWanted: () => boolean,
  keep: (recording: Recording) => void
): Promise<RecorderStatus | null> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    if (isWanted()) keep(recordFrom(stream))
    else releaseMicrophone(stream)
    return isWanted() ? RECORDING : null
  } catch (e) {
    const error = e instanceof Error ? e.message : DENIED
    return isWanted() ? { isRecording: false, error } : null
  }
}

function recordFrom(stream: MediaStream): Recording {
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
      releaseMicrophone(recording.stream)
      onStopped()
      resolve(new Blob(recording.chunks, { type: recording.mimeType }))
    }
    recording.recorder.stop()
  })
}

function releaseMicrophone(stream: MediaStream | undefined): void {
  stream?.getTracks().forEach((track) => track.stop())
}
