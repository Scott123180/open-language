import { useState } from 'react'

const NORMAL_RATE = 1.0
const SLOWER_RATE = 0.65

interface Playback {
  source: string
  rate: number
}

export interface ReplyAudio {
  /** False while the conversation's voice is missing: nothing plays, nothing is offered. */
  canSpeak: boolean
  source: string | null
  rate: number
  /** True while a line the learner asked for is playing. */
  isPlaying: boolean
  /** Reads a new line aloud as it completes. */
  speak: (messageId: number) => void
  replay: (messageId: number) => void
  playSlower: (messageId: number) => void
  /** Reads something else aloud, which is not a line of the chat. */
  play: (source: string) => void
  markEnded: () => void
  /** The line that is playing is gone. */
  stop: () => void
}

const lineAt = (messageId: number, rate: number): Playback => ({
  source: `/api/audio/tts/${messageId}`,
  rate,
})

/** Which partner line is being read aloud, and how fast. */
export function useReplyAudio(canSpeak: boolean): ReplyAudio {
  const [playback, setPlayback] = useState<Playback | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const stop = () => {
    setIsPlaying(false)
    setPlayback(null)
  }
  return {
    ...{ canSpeak, source: canSpeak ? (playback?.source ?? null) : null },
    rate: playback?.rate ?? NORMAL_RATE,
    ...{ isPlaying, stop, markEnded: () => setIsPlaying(false) },
    speak: (messageId) => setPlayback(lineAt(messageId, NORMAL_RATE)),
    ...waysToPlayAgain(setPlayback, setIsPlaying),
  }
}

/** What the learner asks to hear, which may be what was heard last. */
function waysToPlayAgain(
  setPlayback: (playback: Playback | null) => void,
  setIsPlaying: (isPlaying: boolean) => void
) {
  const start = (next: Playback, isLine: boolean) => {
    setIsPlaying(isLine)
    // Clearing first makes the player start again when it is the same source.
    setPlayback(null)
    setTimeout(() => setPlayback(next), 0)
  }
  return {
    replay: (messageId: number) => start(lineAt(messageId, NORMAL_RATE), true),
    playSlower: (messageId: number) => start(lineAt(messageId, SLOWER_RATE), true),
    play: (source: string) => start({ source, rate: NORMAL_RATE }, false),
  }
}
