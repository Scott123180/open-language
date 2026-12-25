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

/** The last one that was sent, and one before it that the server had: it may have only that. */
function attemptsOf(moment: GuidedMoment): string[] {
  const ids = [moment.sent?.attemptId, pendingAttempt(moment)?.attempt_id]
  return [...new Set(ids.filter((id): id is string => id !== undefined))]
}
