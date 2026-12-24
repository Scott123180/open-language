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
  /** Runs Pass or End, which drop what waits here. */
  dropWith: (act: (onAccepted: () => void) => void) => void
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
  const dropWith = dropperOf(box, clearError)
  const isFinished = state.turn === 'finished'
  useDroppedAtTheEnd(isFinished, dropWith)
  const visibility = visibilityOf(box, canAnswer, isFinished)
  return { box, canAnswer, ...visibility, error, clearError, dropWith, announcement }
}

function visibilityOf(box: MessageBoxControl, canAnswer: boolean, isFinished: boolean) {
  const isInputShown = !isFinished && (canAnswer || box.isRecording || box.isTranscribing)
  return { isInputShown, isWaiting: !isFinished && !isInputShown && box.text.trim() !== '' }
}

/** Speech stops at once. The text goes when the server accepts, so a failed request loses none. */
function dropperOf(box: MessageBoxControl, clearError: () => void): EpisodeBox['dropWith'] {
  const waitingText = box.text.trim()
  return (act) => {
    clearError()
    box.discardSpeech()
    act(() => box.takeOut(waitingText))
  }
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
function useDroppedAtTheEnd(isFinished: boolean, dropWith: EpisodeBox['dropWith']): void {
  useEffect(() => {
    if (isFinished) dropWith((onAccepted) => onAccepted())
    // Once, when the episode finishes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFinished])
}
