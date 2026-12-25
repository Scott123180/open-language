import type { GuidedGoal, GuidedState, NextStep } from './guidedApi'
import {
  CHECKING_MEANING,
  decisionOf,
  isUncertain,
  pendingAttempt,
  shownAttempt,
  type Decision,
  type ShownAttempt,
} from './guidedDecision'
import { hintOffer, withoutButton, type HintOffer } from './guidedHints'
import { currentStep, goalToAnswer } from './guidedRedo'
import { swapOffer, type SwapOffer, type SwapRequest } from './guidedSwap'

/** What the screen may be waiting for. `check` lasts until the fate of an attempt is known. */
export type GuidedRequest =
  | 'resume'
  | 'opening'
  | 'reply'
  | 'goal'
  | 'check'
  /** Reads the state every second until a check has ended. */
  | 'look'
  | 'continue'
  | 'drop'
  | 'state'
/**
 * What the card's Retry can ask for again. The others have their own way: an attempt goes back in
 * the message box, and a hint and a decision have their own buttons.
 */
export type RetryableRequest = Exclude<GuidedRequest, 'check' | 'look' | 'continue' | 'drop'>

interface SentWords {
  attemptId: string
  content: string
  /**
   * The learner's latest message when it was sent. A newer one means that it joined, also if only
   * a later read says so.
   */
  after: number
}

/** All that decides what is shown: the last state, and what became of the requests since. */
export interface GuidedMoment {
  /** Null until the page has been opened. */
  state: GuidedState | null
  running: readonly GuidedRequest[]
  failures: Partial<Record<GuidedRequest, string>>
  /** The words of a partner line are arriving. */
  isLineArriving: boolean
  /** The goal that was just met. The reply takes its place. */
  metGoal: GuidedGoal | null
  /** The attempt whose fate is open. */
  sent: SentWords | null
  /** The attempts that the learner took back. They are not shown again, whatever the server says. */
  droppedAttemptIds: readonly string[]
  /** Hints that are being made or could not be, by goal: a redo can ask for them beside another. */
  hintRequests: Readonly<Record<number, HintRequest>>
  swap: SwapRequest | null
  /** Set while a redo is open. */
  redoneMessageId: number | null
  /**
   * The versions that were sent in the redo that is open, the last one first. One that was reported
   * as not sent may still be on its way.
   */
  redoAttemptIds: readonly string[]
  /** The last message that took the place of an exchange. */
  rewrittenAs: number | null
}

/** On its way without a failure. */
export interface HintRequest {
  failure: string | null
}

export interface FailureNotice {
  message: string
  retry: RetryableRequest
}

export type GuidedCard =
  | { kind: 'waiting'; text: string }
  | ({ kind: 'failed' } & FailureNotice)
  | {
      kind: 'goal'
      goal: GuidedGoal
      isMet: boolean
      notice: FailureNotice | null
      /** Null once the goal is met. */
      hint: HintOffer | null
      /** Null when no other goal can take the place of this one. */
      swap: SwapOffer | null
      /** Set while the learner chooses what to do with an attempt. */
      decision: Decision | null
    }

export interface GuidedScreen {
  card: GuidedCard | null
  /** What was said, and has not joined the conversation. */
  attempt: ShownAttempt | null
  /** The message box and the microphone. */
  isBoxOn: boolean
  canSend: boolean
  /** The goal is one that was answered before. */
  isRedoing: boolean
}

export const YOU_WANT_TO_SAY = 'You want to say'
export const GOT_IT_ACROSS = 'Got it across'
const STARTING: GuidedCard = { kind: 'waiting', text: 'Starting the conversation…' }
const PREPARING_GOAL: GuidedCard = { kind: 'waiting', text: 'Preparing your next goal…' }

export const NOTHING_YET: GuidedMoment = {
  state: null,
  running: [],
  failures: {},
  isLineArriving: false,
  metGoal: null,
  sent: null,
  droppedAttemptIds: [],
  hintRequests: {},
  swap: null,
  redoneMessageId: null,
  redoAttemptIds: [],
  rewrittenAs: null,
}
export const ENDED_SCREEN: GuidedScreen = {
  card: null,
  attempt: null,
  isBoxOn: false,
  canSend: false,
  isRedoing: false,
}

/** The screen for a moment (012 ui-state §4). */
export function guidedScreen(moment: GuidedMoment): GuidedScreen {
  const { running } = moment
  const step = stepShown(moment)
  const isJoining = running.includes('check') || running.includes('continue')
  const isBoxOn = !isJoining && (step === 'answer' || step === 'decide' || isUncertain(moment))
  // Until a dropped attempt is gone for sure, the next one would be refused.
  const canSend = isBoxOn && !isUncertain(moment) && !running.includes('drop')
  const isRedoing = moment.redoneMessageId !== null
  return { card: cardFor(moment), attempt: shownAttempt(moment), isBoxOn, canSend, isRedoing }
}

/** A redo can be answered whatever the newer goal is waiting for (012 FR-040, FR-064). */
function stepShown(moment: GuidedMoment): NextStep | null {
  const step = currentStep(moment)
  const isAboutAttempt = step === 'check' || step === 'decide'
  return moment.redoneMessageId === null || isAboutAttempt ? step : 'answer'
}

function cardFor(moment: GuidedMoment): GuidedCard | null {
  const { state, metGoal, isLineArriving } = moment
  if (!state) return failureOf('resume', moment)
  const goal = goalToAnswer(moment)
  const unknown = failureOf('state', moment)
  if (unknown) return goal ? goalCard(moment, goal, unknown) : unknown
  if (metGoal) return { ...goalCard(moment, metGoal), isMet: true, hint: null, swap: null }
  switch (stepShown(moment)) {
    case 'open':
      return failureOf('opening', moment) ?? (isLineArriving ? null : STARTING)
    case 'reply':
      return failureOf('reply', moment)
    case 'goal':
      return failureOf('goal', moment) ?? PREPARING_GOAL
    default:
      return goal && goalCard(moment, goal)
  }
}

type FailedCard = Extract<GuidedCard, { kind: 'failed' }>

function failureOf(request: RetryableRequest, { failures }: GuidedMoment): FailedCard | null {
  const message = failures[request]
  return message === undefined ? null : { kind: 'failed', message, retry: request }
}

function goalCard(moment: GuidedMoment, goal: GuidedGoal, failure?: FailedCard) {
  const decision = decisionOf(moment)
  const isSwappable = decision === null && moment.redoneMessageId === null
  const swap = isSwappable ? swapOffer(moment, goal) : null
  const hint = hintOffer(moment, goal)
  return {
    ...{ kind: 'goal' as const, goal, isMet: false, decision },
    notice: failure ? { message: failure.message, retry: failure.retry } : null,
    hint: decision
      ? withoutButton(hint)
      : { ...hint, message: swap?.message ? null : hint.message },
    swap,
  }
}

/** The screen in one sentence, for those who do not see it. */
export function screenText({ card, attempt }: GuidedScreen): string | null {
  if (attempt?.isChecking) return CHECKING_MEANING
  return card && cardText(card)
}

/** The card in one sentence, for those who do not see it. */
export function cardText(card: GuidedCard): string {
  if (card.kind === 'waiting') return card.text
  if (card.kind === 'failed') return card.message
  if (card.isMet) return GOT_IT_ACROSS
  return card.notice?.message ?? card.decision?.feedback ?? `${YOU_WANT_TO_SAY}: ${card.goal.text}`
}

/** Answers can overtake each other. Both numbers only ever grow (012 data-model §5.1). */
export function isOutdated(answer: GuidedState, last: GuidedState | null): boolean {
  if (!last) return false
  const isOlderLine = (answer.last_message_id ?? 0) < (last.last_message_id ?? 0)
  return isOlderLine || answer.state_number < last.state_number
}

export function withAnswer(moment: GuidedMoment, state: GuidedState): GuidedMoment {
  const hasJoined = state.joined !== null || hasAttemptJoined(moment, state)
  const next = { ...atLine(moment, state.last_message_id), state }
  const sent = hasJoined ? null : (moment.sent ?? sentElsewhere(next))
  const isStillRedone = state.latest_learner_message_id === moment.redoneMessageId
  return {
    ...next,
    ...{ sent, metGoal: metGoalAfter(moment, state, hasJoined) },
    redoneMessageId: isStillRedone && state.next_step !== 'none' ? moment.redoneMessageId : null,
  }
}

/** What was asked for after an older line is no news for this one, however it ends. */
function atLine(moment: GuidedMoment, lineId: number | null): GuidedMoment {
  if (moment.state === null || moment.state.last_message_id === lineId) return moment
  return withoutRequest(withoutRequest(moment, 'goal'), 'reply')
}

const hasAttemptJoined = ({ sent }: GuidedMoment, state: GuidedState): boolean =>
  sent !== null && latestMessageOf(state) > sent.after

/** Before a reload, for example. */
function sentElsewhere(moment: GuidedMoment): SentWords | null {
  const attempt = pendingAttempt(moment)
  if (!attempt) return null
  const { attempt_id: attemptId, content } = attempt
  return { attemptId, content, after: latestMessageOf(moment.state) }
}

const latestMessageOf = (state: GuidedState | null): number => state?.latest_learner_message_id ?? 0

/** Once there is a reply, the met goal has had its time. */
function metGoalAfter(
  moment: GuidedMoment,
  state: GuidedState,
  hasJoined: boolean
): GuidedGoal | null {
  if (state.next_step !== 'reply') return null
  const outcome = state.outcomes[latestMessageOf(state)]
  return hasJoined && outcome === 'met' ? state.answered_goal : moment.metGoal
}

export const withAttempt = (
  moment: GuidedMoment,
  { attemptId, content }: Omit<SentWords, 'after'>
): GuidedMoment => ({
  ...moment,
  sent: { attemptId, content, after: latestMessageOf(moment.state) },
  redoAttemptIds: moment.redoneMessageId === null ? [] : [attemptId, ...moment.redoAttemptIds],
  // The server would throw it away (012 FR-040).
  swap: null,
})

/** Its words went back in the box. */
export const withoutAttempt = (moment: GuidedMoment): GuidedMoment => ({
  ...moment,
  sent: null,
})

/** Try again and Cancel: it is gone for the learner before the server has heard of it. */
export const withoutDroppedAttempt = (moment: GuidedMoment, attemptId: string): GuidedMoment => ({
  ...withoutAttempt(moment),
  running: moment.running.filter((request) => request !== 'check' && request !== 'continue'),
  droppedAttemptIds: [...moment.droppedAttemptIds, attemptId],
})

/** The message whose goal was met a moment ago, if any. */
export const justMetMessage = ({ metGoal, state }: GuidedMoment): number | null =>
  metGoal && state ? state.latest_learner_message_id : null

export const withRequest = (moment: GuidedMoment, request: GuidedRequest): GuidedMoment => ({
  ...withoutRequest(moment, request),
  running: [...moment.running, request],
})

/** Ends a request, and forgets how it failed before. */
export const withoutRequest = (moment: GuidedMoment, request: GuidedRequest): GuidedMoment => ({
  ...moment,
  running: moment.running.filter((other) => other !== request),
  failures: { ...moment.failures, [request]: undefined },
})

export const withFailure = (
  moment: GuidedMoment,
  request: GuidedRequest,
  message: string
): GuidedMoment => ({
  ...withoutRequest(moment, request),
  failures: { ...moment.failures, [request]: message },
  isLineArriving: false,
  metGoal: null,
})

export const withFirstWords = (moment: GuidedMoment): GuidedMoment => ({
  ...moment,
  isLineArriving: true,
  metGoal: null,
})

/** A partner line is complete and saved, so a goal for it is due. */
export const withPartnerLine = (moment: GuidedMoment, messageId: number): GuidedMoment => ({
  ...atLine(moment, messageId),
  state: moment.state && {
    ...moment.state,
    next_step: 'goal',
    goal: null,
    last_message_id: messageId,
  },
  isLineArriving: false,
  metGoal: null,
})
