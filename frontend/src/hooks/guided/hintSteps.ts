import { openHints, RefusedError, type GuidedState } from '../../services/guidedApi'
import { withFailure, withoutRequest, withRequest } from '../../services/guidedScreen'
import { learn, refresh, type GuidedSession } from './guidedSession'
import { follow, providerMessage, withReason } from './guidedSteps'

const HINT_FAILED = 'The hint could not be loaded. Please try again.'

/** Opens the next hint. The learner may answer, and the chat may move on, before it is there. */
export async function openNextHint(session: GuidedSession): Promise<void> {
  const { now, change, isOpen } = session
  const { state, running } = now()
  const goal = state?.goal
  if (!goal || running.includes('hint')) return
  change((moment) => withRequest(moment, 'hint'))
  const wanted = goal.hints_opened + 1
  const failure = await askForHint(session, goal.id, wanted)
  const latest = now().state?.goal
  // Another goal has forgotten this request, and may have one of its own.
  if (!isOpen() || latest?.id !== goal.id) return
  // The hint may have been opened although its answer was lost.
  const hasFailed = failure !== null && latest.hints_opened < wanted
  change((moment) =>
    hasFailed ? withFailure(moment, 'hint', failure) : withoutRequest(moment, 'hint')
  )
}

/** Returns what to tell the learner if the hint is not there, or null. */
async function askForHint(
  session: GuidedSession,
  goalId: number,
  opened: number
): Promise<string | null> {
  try {
    await takeIn(session, await openHints(session.conversationId, goalId, opened))
    return null
  } catch (error) {
    await followRead(session)
    return withReason(HINT_FAILED, error instanceof RefusedError ? providerMessage(error) : '')
  }
}

async function takeIn(session: GuidedSession, state: GuidedState): Promise<void> {
  await followIfMoved(session, () => learn(session, state))
}

async function followRead(session: GuidedSession): Promise<void> {
  await followIfMoved(session, () => refresh(session))
}

/** Only when nothing else here will: an attempt and a watched check follow by themselves. */
async function followIfMoved(
  session: GuidedSession,
  update: () => Promise<unknown>
): Promise<void> {
  const { now } = session
  const before = now().state?.next_step
  await update()
  const isLearnersTurn = before === 'answer' || before === 'decide'
  const isBusy = now().running.some((request) => request !== 'hint')
  if (isLearnersTurn && !isBusy && now().state?.next_step !== before) await follow(session)
}
