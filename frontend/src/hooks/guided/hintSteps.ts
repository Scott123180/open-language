import { openHints, RefusedError, type GuidedState } from '../../services/guidedApi'
import { isUncertain } from '../../services/guidedDecision'
import {
  hintOffer,
  withHintFailure,
  withHintRequest,
  withoutHintRequest,
} from '../../services/guidedHints'
import { goalToAnswer } from '../../services/guidedRedo'
import { learn, refresh, type GuidedSession } from './guidedSession'
import { follow, providerMessage, withReason } from './guidedSteps'

const HINT_FAILED = 'The hint could not be loaded. Please try again.'

/** Opens the next hint. The learner may answer, and the chat may move on, before it is there. */
export async function openNextHint(session: GuidedSession): Promise<void> {
  const { now, change, isOpen } = session
  const goal = goalToAnswer(now())
  if (!goal || hintOffer(now(), goal).isOff) return
  change((moment) => withHintRequest(moment, goal.id))
  const wanted = goal.hints_opened + 1
  const { answer, failure } = await askForHint(session, goal.id, wanted)
  // Only the read that Retry asks for may end that state: it also settles a lost attempt.
  if (!isUncertain(now())) await (answer ? learn(session, answer) : refresh(session))
  if (!isOpen()) return
  endHint(session, goal.id, failure === null ? null : { message: failure, wanted })
  await follow(session)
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
  const { goal, answered_goal } = now().state ?? {}
  const latest = [goal, answered_goal].find((shown) => shown?.id === goalId)
  // The hint may have been opened although its answer was lost.
  const hasFailed = failure !== null && (latest?.hints_opened ?? 0) < failure.wanted
  change((moment) =>
    hasFailed
      ? withHintFailure(moment, goalId, failure.message)
      : withoutHintRequest(moment, goalId)
  )
}
