import { openHints, RefusedError, type GuidedState, type NextStep } from '../../services/guidedApi'
import { isUncertain } from '../../services/guidedDecision'
import { hintOffer } from '../../services/guidedHints'
import { withFailure, withoutRequest, withRequest } from '../../services/guidedScreen'
import { learn, refresh, type GuidedSession } from './guidedSession'
import { follow, providerMessage, withReason } from './guidedSteps'

const HINT_FAILED = 'The hint could not be loaded. Please try again.'

/** Opens the next hint. The learner may answer, and the chat may move on, before it is there. */
export async function openNextHint(session: GuidedSession): Promise<void> {
  const { now, change, isOpen } = session
  const goal = now().state?.goal
  if (!goal || hintOffer(now(), goal).isOff) return
  change((moment) => withRequest(moment, 'hint'))
  const wanted = goal.hints_opened + 1
  const { answer, failure } = await askForHint(session, goal.id, wanted)
  // Only the read that Retry asks for may end that state: it also settles a lost attempt.
  const stepBefore = isUncertain(now()) ? null : now().state?.next_step
  if (stepBefore) await (answer ? learn(session, answer) : refresh(session))
  if (!isOpen()) return
  endHint(session, goal.id, failure === null ? null : { message: failure, wanted })
  if (stepBefore && hasMovedOn(session, stepBefore)) await follow(session)
}

interface HintAnswer {
  answer: GuidedState | null
  /** What to tell the learner if the hint is not there. */
  failure: string | null
}

async function askForHint(
  { conversationId }: GuidedSession,
  goalId: number,
  opened: number
): Promise<HintAnswer> {
  try {
    return { answer: await openHints(conversationId, goalId, opened), failure: null }
  } catch (error) {
    const reason = error instanceof RefusedError ? providerMessage(error) : ''
    return { answer: null, failure: withReason(HINT_FAILED, reason) }
  }
}

function endHint(
  { now, change }: GuidedSession,
  goalId: number,
  failure: { message: string; wanted: number } | null
): void {
  const latest = now().state?.goal
  // Another goal has forgotten this request, and may have one of its own.
  if (latest?.id !== goalId) return
  // The hint may have been opened although its answer was lost.
  const hasFailed = failure !== null && latest.hints_opened < failure.wanted
  change((moment) =>
    hasFailed ? withFailure(moment, 'hint', failure.message) : withoutRequest(moment, 'hint')
  )
}

/** Only when nothing else here will follow: an attempt and a watched check do so by themselves. */
function hasMovedOn({ now }: GuidedSession, stepBefore: NextStep): boolean {
  const isLearnersTurn = stepBefore === 'answer' || stepBefore === 'decide'
  const isBusy = now().running.some((request) => request !== 'hint')
  const isElsewhere = now().state?.next_step !== stepBefore
  return isLearnersTurn && !isBusy && !isUncertain(now()) && isElsewhere
}
