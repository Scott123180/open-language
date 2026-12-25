import { CONNECTION_LOST, CONNECTION_LOST_UNSENT } from '../../services/connection'
import { checkAgain, continueAsSaid, dropAttempt, type GuidedState } from '../../services/guidedApi'
import { decisionOf, type Decision } from '../../services/guidedDecision'
import {
  withFailure,
  withoutDroppedAttempt,
  withoutRequest,
  withRequest,
} from '../../services/guidedScreen'
import { learn, refresh, type GuidedSession } from './guidedSession'
import { follow, refusalOr } from './guidedSteps'

type DecisionRequest = 'check' | 'continue' | 'drop'

interface Choice {
  request: DecisionRequest
  ask: (conversationId: number, attemptId: string) => Promise<GuidedState>
  /** What to say when nobody knows whether it was heard. */
  lost: string
}

const CHECK: Choice = { request: 'check', ask: checkAgain, lost: CONNECTION_LOST }
const CONTINUE: Choice = { request: 'continue', ask: continueAsSaid, lost: CONNECTION_LOST }
const DROP: Choice = { request: 'drop', ask: dropAttempt, lost: CONNECTION_LOST_UNSENT }

/** Retry after a check that failed (012 FR-062). */
export const retryCheck = (session: GuidedSession) => choose(session, CHECK)

/** The attempt joins as it was said (012 FR-058). */
export const goOnAsSaid = (session: GuidedSession) => choose(session, CONTINUE)

/** Try again: the attempt leaves at once, and its words are returned for the message box. */
export function takeBackAttempt(session: GuidedSession): string | null {
  const decision = openDecision(session)
  if (!decision) return null
  const { attemptId, content } = decision
  session.change((moment) => withoutDroppedAttempt(moment, attemptId))
  void carryOut(session, attemptId, DROP)
  return content
}

async function choose(session: GuidedSession, choice: Choice): Promise<void> {
  const decision = openDecision(session)
  if (decision) await carryOut(session, decision.attemptId, choice)
}

/** Null when there is nothing to decide, or it has been decided a moment ago. */
function openDecision({ now, isOpen }: GuidedSession): Decision | null {
  const isDecided = now().running.includes('continue')
  return isOpen() && !isDecided ? decisionOf(now()) : null
}

async function carryOut(session: GuidedSession, attemptId: string, choice: Choice): Promise<void> {
  const { conversationId, change, isOpen } = session
  const { request, ask, lost } = choice
  change((moment) => withRequest(moment, request))
  const error = await ask(conversationId, attemptId)
    .then((state) => learn(session, state))
    .catch((reason: Error) => reason)
  const isKnown = !error || (await refresh(session))
  if (!isOpen()) return
  change((moment) => withoutRequest(moment, request))
  if (!isKnown) return change((moment) => withFailure(moment, 'state', lost))
  if (error && isStillOpen(session, attemptId)) session.showError(refusalOr(error))
  await follow(session)
}

const isStillOpen = ({ now }: GuidedSession, attemptId: string): boolean =>
  decisionOf(now())?.attemptId === attemptId
