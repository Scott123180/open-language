import { dropAttempt } from '../../services/guidedApi'
import {
  withFailure,
  withoutDroppedAttempt,
  withoutRequest,
  withRequest,
} from '../../services/guidedScreen'
import { learn, refresh, type GuidedSession } from './guidedSession'
import { follow } from './guidedSteps'

/** Two attempts at most, and a connection that was lost once may be back. */
const DROP_TRIES = 4

/**
 * Try again and Cancel. The attempts leave the screen at once, and Send stays off until the server
 * has let them go. `lost` is what to say when nobody knows whether it has. Retry then goes on here.
 */
export async function takeBack(
  session: GuidedSession,
  attemptIds: readonly [string, ...string[]],
  lost: string
): Promise<void> {
  const { change, isOpen, unsettled, notTakenBack } = session
  unsettled.current = null
  change((moment) => withRequest(attemptIds.reduce(withoutDroppedAttempt, moment), 'drop'))
  notTakenBack.current = await dropSurely(session, attemptIds[0])
  if (!isOpen()) return
  change((moment) => withoutRequest(moment, 'drop'))
  if (notTakenBack.current) return change((moment) => withFailure(moment, 'state', lost))
  // The answer has told the state, too.
  change((moment) => withoutRequest(moment, 'state'))
  await follow(session)
}

/**
 * An attempt that stays could still replace the exchange. So a lost request is made again, and an
 * earlier attempt goes too: the server keeps that one if the later one never arrived. Returns the
 * attempt that may still be there, or null.
 */
async function dropSurely(session: GuidedSession, firstId: string): Promise<string | null> {
  const roundBefore = session.now().state?.round ?? 0
  let attemptId: string | null = firstId
  for (let tries = 0; attemptId !== null && tries < DROP_TRIES; tries++) {
    const isDropped = await drop(session, attemptId)
    if (!isDropped && !(await refresh(session))) return attemptId
    const isOver = isDropped || isRefusedNow(session, roundBefore)
    attemptId = attemptLeftBehind(session) ?? (isOver ? null : attemptId)
  }
  return attemptId
}

/** Not being there is not enough: an attempt that is still on its way joins if its round is open. */
function isRefusedNow({ now }: GuidedSession, roundBefore: number): boolean {
  const { state } = now()
  return state !== null && (state.round > roundBefore || state.next_step === 'none')
}

const drop = (session: GuidedSession, attemptId: string): Promise<boolean> =>
  dropAttempt(session.conversationId, attemptId)
    .then((state) => learn(session, state))
    .then(() => true)
    .catch(() => false)

/** An attempt that was taken back, but that the server still has. */
function attemptLeftBehind({ now }: GuidedSession): string | null {
  const { state, droppedAttemptIds } = now()
  const id = state?.attempt?.attempt_id
  return id !== undefined && droppedAttemptIds.includes(id) ? id : null
}
