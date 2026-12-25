import { CONNECTION_LOST } from '../../services/connection'
import { pendingAttempt } from '../../services/guidedDecision'
import { withoutRedo } from '../../services/guidedRedo'
import type { GuidedMoment } from '../../services/guidedScreen'
import type { GuidedSession } from './guidedSession'
import { takeBack } from './takeBack'

/**
 * Closes the redo. The screen then shows what the server has, which may be newer than what was there
 * before. A version that was sent is taken back; it may have joined already (012 ui-state §3).
 */
export async function cancelRedo(session: GuidedSession): Promise<void> {
  const [first, ...earlier] = attemptsOf(session.now())
  session.change(withoutRedo)
  if (first) await takeBack(session, [first, ...earlier], CONNECTION_LOST)
}

/**
 * The last one that was sent comes first, then those before it: the server may have any of them. One
 * that was reported as not sent counts too. If it is still on its way, the server refuses it once a
 * later request has taken it back.
 */
function attemptsOf(moment: GuidedMoment): string[] {
  const pending = pendingAttempt(moment)?.attempt_id
  const ids = new Set([...moment.redoAttemptIds, ...(pending === undefined ? [] : [pending])])
  return [...ids].filter((id) => !moment.droppedAttemptIds.includes(id))
}
