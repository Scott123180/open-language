import { dropAttempt } from '../../services/guidedApi'
import {
  withFailure,
  withoutDroppedAttempt,
  withoutRequest,
  withRequest,
} from '../../services/guidedScreen'
import { learn, refresh, type GuidedSession } from './guidedSession'
import { follow } from './guidedSteps'

/** A connection that was lost once may be back. */
const DROP_TRIES = 2

/**
 * Try again and Cancel. The attempt leaves the screen at once, and Send stays off until the server
 * has let it go. `lost` is what to say when nobody knows whether it has.
 */
export async function takeBack(
  session: GuidedSession,
  attemptId: string,
  lost: string
): Promise<void> {
  const { change, isOpen, unsettled } = session
  unsettled.current = null
  change((moment) => withRequest(withoutDroppedAttempt(moment, attemptId), 'drop'))
  const isGone = await dropSurely(session, attemptId)
  if (!isOpen()) return
  change((moment) => withoutRequest(moment, 'drop'))
  if (!isGone) return change((moment) => withFailure(moment, 'state', lost))
  // The answer has told the state, too.
  change((moment) => withoutRequest(moment, 'state'))
  await follow(session)
}

/** A check that goes on could still replace the exchange, so a lost request is made again. */
async function dropSurely(session: GuidedSession, attemptId: string): Promise<boolean> {
  for (let tries = 0; tries < DROP_TRIES; tries++) {
    const isAnswered = await drop(session, attemptId)
    if (isAnswered) return true
    if (!(await refresh(session))) return false
    if (session.now().state?.attempt?.attempt_id !== attemptId) return true
  }
  return false
}

const drop = (session: GuidedSession, attemptId: string): Promise<boolean> =>
  dropAttempt(session.conversationId, attemptId)
    .then((state) => learn(session, state))
    .then(() => true)
    .catch(() => false)

/** An attempt that was taken back, but that the server still has: its request never arrived. */
export function attemptLeftBehind({ now }: GuidedSession): string | null {
  const { state, droppedAttemptIds } = now()
  const id = state?.attempt?.attempt_id
  return id !== undefined && droppedAttemptIds.includes(id) ? id : null
}
