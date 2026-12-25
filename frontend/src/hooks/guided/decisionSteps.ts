import { CONNECTION_LOST, CONNECTION_LOST_UNSENT } from '../../services/connection'
import { checkAgain, continueAsSaid, type GuidedState } from '../../services/guidedApi'
import { decisionOf, type Decision } from '../../services/guidedDecision'
import { withAttempt, withFailure, withoutRequest, withRequest } from '../../services/guidedScreen'
import { learn, refresh, type GuidedSession } from './guidedSession'
import { follow, refusalOr } from './guidedSteps'
import { takeBack } from './takeBack'

interface Choice {
  request: 'check' | 'continue'
  ask: (conversationId: number, attemptId: string) => Promise<GuidedState>
}

const CHECK: Choice = { request: 'check', ask: checkAgain }
const CONTINUE: Choice = { request: 'continue', ask: continueAsSaid }

/** Retry after a check that failed (012 FR-062). */
export async function retryCheck(session: GuidedSession): Promise<void> {
  const decision = openDecision(session)
  if (!decision) return
  // Another attempt may have been sent since, here or in another tab.
  session.change((moment) => withAttempt(moment, decision))
  await carryOut(session, decision.attemptId, CHECK)
}

/** The attempt joins as it was said (012 FR-058). */
export async function goOnAsSaid(session: GuidedSession): Promise<void> {
  const decision = openDecision(session)
  if (decision) await carryOut(session, decision.attemptId, CONTINUE)
}

/** Try again: the attempt leaves at once, and its words are returned for the message box. */
export function takeBackAttempt(session: GuidedSession): string | null {
  const decision = openDecision(session)
  if (!decision) return null
  const { attemptId, content } = decision
  void takeBack(session, [attemptId], CONNECTION_LOST_UNSENT)
  return content
}

/** Null when there is nothing to decide, or it has been decided a moment ago. */
function openDecision({ now, isOpen }: GuidedSession): Decision | null {
  const isDecided = now().running.includes('continue')
  return isOpen() && !isDecided ? decisionOf(now()) : null
}

async function carryOut(session: GuidedSession, attemptId: string, choice: Choice): Promise<void> {
  const { conversationId, now, change, isOpen } = session
  const { request, ask } = choice
  const isTakenBack = () => now().droppedAttemptIds.includes(attemptId)
  change((moment) => withRequest(moment, request))
  const error = await ask(conversationId, attemptId)
    .then((state) => learn(session, state))
    .catch((reason: Error) => reason)
  if (isTakenBack()) return
  const isKnown = !error || (await refresh(session))
  if (!isOpen() || isTakenBack()) return
  change((moment) => withoutRequest(moment, request))
  if (!isKnown) return change((moment) => withFailure(moment, 'state', CONNECTION_LOST))
  if (error && isStillOpen(session, attemptId)) session.showError(refusalOr(error))
  await follow(session)
}

const isStillOpen = ({ now }: GuidedSession, attemptId: string): boolean =>
  decisionOf(now())?.attemptId === attemptId
