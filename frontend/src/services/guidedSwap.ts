import type { GuidedGoal } from './guidedApi'
import { isUncertain, shownAttempt } from './guidedDecision'
import { withoutHintRequest } from './guidedHints'
import type { GuidedMoment, GuidedRequest } from './guidedScreen'

/** The way to a goal that suits the learner better, and what became of the last press. */
export interface SwapOffer {
  isWaiting: boolean
  /** It cannot be pressed: one is on its way, or an attempt still belongs to this goal. */
  isOff: boolean
  message: string | null
}

/** Asks for another goal in the place of this one. On its way without a failure. */
export interface SwapRequest {
  goalId: number
  failure: string | null
}

const SETTLING: readonly GuidedRequest[] = ['check', 'drop']
const FINDING = 'Finding something else…'

export function swapOffer(moment: GuidedMoment, goal: GuidedGoal): SwapOffer {
  const request = moment.swap?.goalId === goal.id ? moment.swap : null
  const isWaiting = request !== null && request.failure === null
  return {
    isWaiting,
    isOff: isWaiting || isAttemptPending(moment) || isUncertain(moment),
    message: isWaiting ? FINDING : (request?.failure ?? null),
  }
}

/** The server refuses a swap then. One that is being taken back is pending until that is answered. */
const isAttemptPending = (moment: GuidedMoment): boolean =>
  shownAttempt(moment) !== null || moment.running.some((request) => SETTLING.includes(request))

/** The last press counts, so a hint that failed before is no news any more. */
export function withSwapRequest(moment: GuidedMoment, goalId: number): GuidedMoment {
  const hasHintFailed = typeof moment.hintRequests[goalId]?.failure === 'string'
  const rest = hasHintFailed ? withoutHintRequest(moment, goalId) : moment
  return { ...rest, swap: { goalId, failure: null } }
}

export const withSwapFailure = (moment: GuidedMoment, failure: string): GuidedMoment => ({
  ...moment,
  swap: moment.swap && { ...moment.swap, failure },
})

export const withoutSwap = (moment: GuidedMoment): GuidedMoment => ({ ...moment, swap: null })
