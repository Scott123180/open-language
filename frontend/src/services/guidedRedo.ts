import type { GuidedGoal, NextStep } from './guidedApi'
import { isUncertain, pendingAttempt } from './guidedDecision'
import type { GuidedMoment, GuidedRequest } from './guidedScreen'

/** The request that does what the server says comes next. */
const REQUESTS: Partial<Record<NextStep, GuidedRequest>> = {
  open: 'opening',
  reply: 'reply',
  goal: 'goal',
  check: 'look',
}
/** What decides about an attempt. Each of them goes on by itself once that is done. */
const SETTLING: readonly GuidedRequest[] = ['check', 'continue', 'drop']

/** What the saved conversation waits for, apart from an attempt that is not shown here. */
export function currentStep(moment: GuidedMoment): NextStep | null {
  const { state } = moment
  if (!state) return null
  const isAboutAttempt = state.next_step === 'check' || state.next_step === 'decide'
  if (!isAboutAttempt || !state.attempt || pendingAttempt(moment)) return state.next_step
  if (state.last_message_id === state.latest_learner_message_id) return 'reply'
  return state.goal ? 'answer' : 'goal'
}

/** What is to be done now, or null if it is being done, has failed, or nobody knows. */
export function nextToDo(moment: GuidedMoment): NextStep | null {
  const { running, failures } = moment
  const step = currentStep(moment)
  const request = step && REQUESTS[step]
  const isInHand = running.some((other) => other === request || SETTLING.includes(other))
  const hasFailed = request != null && failures[request] !== undefined
  return isInHand || hasFailed || isUncertain(moment) ? null : step
}

/** Redo: the goal that the message answered is the one to answer again (012 FR-064). */
export const withRedo = (moment: GuidedMoment): GuidedMoment => ({
  ...moment,
  redoneMessageId: moment.state?.latest_learner_message_id ?? null,
  redoAttemptIds: [],
})

export const withoutRedo = (moment: GuidedMoment): GuidedMoment => ({
  ...moment,
  redoneMessageId: null,
  redoAttemptIds: [],
})

/** The goal that the learner answers now: during a redo, not the newest one. */
export const goalToAnswer = ({ state, redoneMessageId }: GuidedMoment): GuidedGoal | null =>
  (redoneMessageId === null ? state?.goal : state?.answered_goal) ?? null

/** The partner's answer to the latest message is still to come. */
export const isReplyDue = (moment: GuidedMoment): boolean =>
  currentStep(moment) === 'reply' && moment.failures.reply === undefined

/** This message took the place of an exchange. */
export const withRewritten = (moment: GuidedMoment, messageId: number): GuidedMoment => ({
  ...moment,
  rewrittenAs: messageId,
})

/** Tells an open Summary that it is out of date, but not before there is a new reply (FR-022). */
export function summaryRevision({ rewrittenAs, state, failures }: GuidedMoment): number | null {
  const isUnanswered = rewrittenAs !== null && state?.last_message_id === rewrittenAs
  return isUnanswered && failures.reply === undefined ? null : (rewrittenAs ?? 0)
}
