import { CONNECTION_LOST } from '../../services/connection'
import { withoutRedo } from '../../services/guidedRedo'
import type { GuidedSession } from './guidedSession'
import { takeBack } from './takeBack'

/**
 * Closes the redo. The screen then shows what the server has, which may be newer than what was there
 * before. A version that was sent is taken back; it may have joined already (012 ui-state §3).
 */
export async function cancelRedo(session: GuidedSession): Promise<void> {
  const { now, change } = session
  const { sent } = now()
  change(withoutRedo)
  if (sent) await takeBack(session, sent.attemptId, CONNECTION_LOST)
}
