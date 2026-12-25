import type { GuidedAttempt } from './guidedApi'
import type { Mark } from './goalMarks'
import type { GuidedMoment } from './guidedScreen'

export const CHECKING_MEANING = 'Checking your meaning…'

/** What the learner said that is not part of the conversation (012 FR-053). */
export interface ShownAttempt {
  content: string
  isChecking: boolean
}

/** What was found out about an attempt that did not join. The learner decides what comes next. */
export interface Decision {
  attemptId: string
  content: string
  kind: Exclude<GuidedAttempt['state'], 'checking'>
  feedback: string
  marks: Mark[]
}

/** While its check is awaited here, an attempt is shown as it was sent, whatever else is heard. */
export function shownAttempt(moment: GuidedMoment): ShownAttempt | null {
  if (moment.sent && isCheckAwaited(moment)) {
    return { content: moment.sent.content, isChecking: true }
  }
  const attempt = pendingAttempt(moment)
  if (!attempt) return null
  const isChecking = attempt.state === 'checking' && !isUncertain(moment)
  return { content: attempt.content, isChecking }
}

export function decisionOf(moment: GuidedMoment): Decision | null {
  const attempt = pendingAttempt(moment)
  if (!attempt || attempt.state === 'checking') return null
  if (isCheckAwaited(moment) || isUncertain(moment)) return null
  const { attempt_id, content, state, feedback, marks } = attempt
  return { attemptId: attempt_id, content, kind: state, feedback: feedback ?? '', marks }
}

/** The state could not be read, so what is shown may be old. */
export const isUncertain = ({ failures, running }: GuidedMoment): boolean =>
  failures.state !== undefined || running.includes('state')

const isCheckAwaited = ({ running }: GuidedMoment): boolean => running.includes('check')

/**
 * The attempt at the goal that shows. One that the learner took back is gone here, also before the
 * server has dropped it. Another tab can have one at the other goal: at the older one in a redo, or
 * at the newer one while a redo is open here.
 */
export function pendingAttempt(moment: MomentOfAttempt): GuidedAttempt | null {
  const { state, droppedAttemptIds, redoneMessageId } = moment
  const attempt = state?.attempt
  if (!attempt || attempt.replaces_message_id !== redoneMessageId) return null
  return droppedAttemptIds.includes(attempt.attempt_id) ? null : attempt
}

type MomentOfAttempt = Pick<GuidedMoment, 'state' | 'droppedAttemptIds' | 'redoneMessageId'>
