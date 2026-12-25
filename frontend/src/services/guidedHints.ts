import type { GuidedGoal } from './guidedApi'
import type { GuidedMoment } from './guidedScreen'

/** The way to the next hint, and what became of the last press. */
export interface HintOffer {
  /** Null once every hint is open. */
  label: string | null
  isWaiting: boolean
  message: string | null
}

export const COULD_START = 'It could start:'
export const ONE_WAY = 'One way to say it'
const PREPARING_HINT = 'Preparing a hint…'
/** By the number of hints that are open. */
const LABELS = ['Hint', 'Next hint: how it starts', 'Next hint: full phrase']

export function hintOffer({ running, failures }: GuidedMoment, goal: GuidedGoal): HintOffer {
  const isWaiting = running.includes('hint')
  const message = isWaiting ? PREPARING_HINT : (failures.hint ?? null)
  return { label: LABELS[goal.hints_opened] ?? null, isWaiting, message }
}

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
