import { useEffect, useState } from 'react'
import { useMessageBox, type MessageBoxControl } from '../chat/useMessageBox'
import type { SendOutcome } from '../chat/sendOutcome'
import { useAnnouncement, type Announcement } from '../useAnnouncement'
import type { LearnerTurn } from '../../services/api'
import type { PodcastEpisode } from './usePodcastEpisode'

export interface EpisodeBox {
  box: MessageBoxControl
  /** The learner may answer now: it is their turn, or they jumped in. */
  canAnswer: boolean
  /** The input bar shows. Speech keeps it open, so that a recording always has its Stop button. */
  isInputShown: boolean
  /** Words wait while the input bar is closed. */
  isWaiting: boolean
  /** Why nothing was heard. */
  error: string | null
  clearError: () => void
  announcement: Announcement | null
}

/** The episode's message box. It outlives the input bar, which comes and goes with the turn. */
export function useEpisodeBox(state: PodcastEpisode): EpisodeBox {
  const [error, setError] = useState<string | null>(null)
  const { announcement, announce } = useAnnouncement()
  const clearError = () => setError(null)
  const canAnswer = state.turn === 'learner' || state.isJumpingIn
  const languageCode = state.episode?.language ?? ''
  const send = canAnswer ? sendTo(state) : keepForLater
  const box = useMessageBox({ languageCode, send, showError: setError, clearError, announce })
  const isFinished = state.turn === 'finished'
  useDiscardedAtTheEnd(isFinished, box.discard)
  const isInputShown = !isFinished && (canAnswer || box.isRecording || box.isTranscribing)
  const isWaiting = !isFinished && !isInputShown && box.text.trim() !== ''
  return { box, canAnswer, isInputShown, isWaiting, error, clearError, announcement }
}

const sendTo =
  (state: PodcastEpisode) =>
  (turn: LearnerTurn, outcome: SendOutcome): void =>
    state.send(turn.content, turn.inputSource, {
      confidence: turn.transcriptionConfidence,
      isReviewed: turn.isReviewed,
      outcome,
    })

/** At the hosts' turn, heard words stay in the box, also with review off. */
const keepForLater = (_turn: LearnerTurn, { onRefused }: SendOutcome): void => onRefused()

/** Nothing can be said after the sign-off, and the microphone must not stay on. */
function useDiscardedAtTheEnd(isFinished: boolean, discard: () => void): void {
  useEffect(() => {
    if (isFinished) discard()
    // Once, when the episode finishes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFinished])
}
