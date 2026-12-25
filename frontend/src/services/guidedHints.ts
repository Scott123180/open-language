import type { GuidedGoal } from './guidedApi'
import { isUncertain } from './guidedDecision'
import type { GuidedMoment, HintRequest } from './guidedScreen'

/** The way to the next hint, and what became of the last press. */
export interface HintOffer {
  /** Null once every hint is open. */
  label: string | null
  isWaiting: boolean
  /** It cannot be pressed: a hint is on its way, or nobody knows where the chat is. */
  isOff: boolean
  message: string | null
}

export const COULD_START = 'It could start:'
export const ONE_WAY = 'One way to say it'
const PREPARING_HINT = 'Preparing a hint…'
/** By the number of hints that are open. */
const LABELS = ['Hint', 'Next hint: how it starts', 'Next hint: full phrase']

export function hintOffer(moment: GuidedMoment, goal: GuidedGoal): HintOffer {
  const request: HintRequest | undefined = moment.hintRequests[goal.id]
  const isWaiting = request?.failure === null
  const message = isWaiting ? PREPARING_HINT : (request?.failure ?? null)
  const isSwapping = moment.swap?.goalId === goal.id && moment.swap.failure === null
  const isOff = isWaiting || isSwapping || isUncertain(moment)
  return { label: LABELS[goal.hints_opened] ?? null, isWaiting, isOff, message }
}

export const withHintRequest = (moment: GuidedMoment, goalId: number): GuidedMoment =>
  withHintRequests(withoutFailedSwap(moment), {
    ...moment.hintRequests,
    [goalId]: { failure: null },
  })

/** The last press counts. */
const withoutFailedSwap = (moment: GuidedMoment): GuidedMoment =>
  typeof moment.swap?.failure === 'string' ? { ...moment, swap: null } : moment

export const withHintFailure = (
  moment: GuidedMoment,
  goalId: number,
  failure: string
): GuidedMoment => withHintRequests(moment, { ...moment.hintRequests, [goalId]: { failure } })

export function withoutHintRequest(moment: GuidedMoment, goalId: number): GuidedMoment {
  const others = { ...moment.hintRequests }
  delete others[goalId]
  return withHintRequests(moment, others)
}

const withHintRequests = (
  moment: GuidedMoment,
  hintRequests: GuidedMoment['hintRequests']
): GuidedMoment => ({ ...moment, hintRequests })

/** Beside a decision there is no button. A failed hint is no news then: it can be asked for later. */
export const withoutButton = (offer: HintOffer): HintOffer => ({
  ...offer,
  label: null,
  message: offer.isWaiting ? offer.message : null,
})

/** The hint that was opened last, in one sentence, for those who do not see it. */
export function newestHint({ hints: { words, start, phrase } }: GuidedGoal): string | null {
  if (phrase) return `${ONE_WAY}: ${phrase}`
  if (start) return `${COULD_START} ${start}`
  return words.map(({ word, meaning }) => `${word}: ${meaning}.`).join(' ') || null
}
