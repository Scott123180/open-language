import { useRef } from 'react'
import { isUncertain } from '../../services/guidedDecision'
import { goalToAnswer, isReplyDue, withRedo } from '../../services/guidedRedo'
import { YOU_WANT_TO_SAY, type GuidedMoment, type GuidedScreen } from '../../services/guidedScreen'
import { EMPTY_BOX, type MessageBox } from '../../services/messageBox'
import { canRedo } from '../../services/redo'
import type { MessageBoxControl } from '../chat/useMessageBox'
import { openWith, useButtonFocus, type RedoOffer } from '../chat/useRedo'
import { latestLearnerLine } from '../chat/useTranscript'
import type { GuidedSession } from './guidedSession'
import { cancelRedo } from './redoSteps'

export interface GuidedRedo extends RedoOffer {
  /** Works until the new version has joined, also while it is checked. */
  cancel: () => void
}

interface RedoParts {
  box: MessageBoxControl
  announce: (text: string) => void
  clearError: () => void
}

/**
 * Redo in a guided practice. The box and its strip are those of a role-play. What differs is that
 * the new version is an attempt: the redo stays open until it joins (012 FR-064, FR-065).
 */
export function useGuidedRedo(
  session: GuidedSession,
  isOpen: boolean,
  parts: RedoParts
): GuidedRedo {
  const setAside = useRef(EMPTY_BOX)
  const { wantButtonFocus, ...buttonFocus } = useButtonFocus()
  const open = () => {
    openRedo(session, parts, (contents) => (setAside.current = contents))
  }
  const cancel = () => {
    wantButtonFocus()
    closeRedo(session, parts, setAside.current)
  }
  return { isOpen, open, cancel, ...buttonFocus }
}

function openRedo(
  session: GuidedSession,
  { box, announce, clearError }: RedoParts,
  keep: (setAside: MessageBox) => void
): void {
  clearError()
  const latest = latestLearnerLine(session.transcript.entries)
  session.dropOutdatedText.current = () => {
    // Only the old words themselves: what the learner changed or records is not lost (FR-025).
    if (latest && isOldTextInBox(session.now())) box.takeOut(latest.content.trim())
  }
  session.change(withRedo)
  openWith({ latest, announce: (text) => announce(withGoal(text, session)) }, box, keep)
}

/** Not after a new version was sent: what is in the box then was written later, or just refused. */
const isOldTextInBox = ({ redoneMessageId, sent, running }: GuidedMoment): boolean =>
  redoneMessageId !== null && sent === null && !running.includes('check')

function closeRedo(
  session: GuidedSession,
  { box, clearError }: RedoParts,
  setAside: MessageBox
): void {
  clearError()
  box.put(setAside)
  session.dropOutdatedText.current = () => box.takeOut(setAside.text.trim())
  void cancelRedo(session)
}

function withGoal(text: string, { now }: GuidedSession): string {
  const goal = goalToAnswer(now())
  return goal ? `${text}. ${YOU_WANT_TO_SAY}: ${goal.text}` : text
}

/** Whether the latest message can be redone now (012 FR-014). */
export function isRedoOffered(
  session: GuidedSession,
  moment: GuidedMoment,
  screen: GuidedScreen,
  { isRecording, isTranscribing }: MessageBoxControl
): boolean {
  const hasEnded = !session.isOpen() || moment.state?.next_step === 'none'
  const offered = canRedo({
    hasLearnerMessage: latestLearnerLine(session.transcript.entries) !== null,
    isReplyArriving: isReplyDue(moment),
    isAttemptOpen: screen.attempt !== null || isUncertain(moment),
    ...{ isRecording, isTranscribing, hasEnded },
  })
  return offered && !screen.isRedoing
}
