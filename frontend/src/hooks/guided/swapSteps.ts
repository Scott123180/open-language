import { swapGoal } from '../../services/guidedApi'
import { isUncertain } from '../../services/guidedDecision'
import { swapOffer, withoutSwap, withSwapFailure, withSwapRequest } from '../../services/guidedSwap'
import { learn, refresh, type GuidedSession } from './guidedSession'
import { follow, providerMessage, withReason } from './guidedSteps'

const SWAP_FAILED = 'Another goal could not be loaded. This one is still here.'

/** Something else: another goal for the same line. An attempt that is sent meanwhile drops it. */
export async function findAnotherGoal(session: GuidedSession): Promise<void> {
  const { now, change, isOpen, conversationId } = session
  const goal = now().state?.goal
  if (!goal || now().redoneMessageId !== null || swapOffer(now(), goal).isOff) return
  change((moment) => withSwapRequest(moment, goal.id))
  const request = now().swap
  const answer = await swapGoal(conversationId, goal.id).catch((reason: Error) => reason)
  // As with a hint, only Retry may end an unknown state.
  if (!isUncertain(now()))
    await (answer instanceof Error ? refresh(session) : learn(session, answer))
  if (!isOpen()) return
  if (now().swap === request) endSwap(session, goal.id, answer instanceof Error ? answer : null)
  await follow(session)
}

/** The state tells whether there is another goal, also when the answer was lost. */
function endSwap({ now, change }: GuidedSession, goalId: number, error: Error | null): void {
  const isStillHere = now().state?.goal?.id === goalId
  const failure = withReason(SWAP_FAILED, error ? providerMessage(error) : '')
  change((moment) => (isStillHere ? withSwapFailure(moment, failure) : withoutSwap(moment)))
}
