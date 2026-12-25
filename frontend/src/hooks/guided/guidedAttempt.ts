import type { LearnerTurn } from '../../services/api'
import { CONNECTION_LOST, CONNECTION_LOST_UNSENT } from '../../services/connection'
import { attemptFrom, RefusedError, sendAttempt } from '../../services/guidedApi'
import {
  guidedScreen,
  withAttempt,
  withFailure,
  withoutAttempt,
  withoutRequest,
  withRequest,
} from '../../services/guidedScreen'
import type { AttemptOutcome } from '../chat/sendOutcome'
import { learn, refresh, type GuidedSession, type SentAttempt } from './guidedSession'
import { follow } from './guidedSteps'
import { attemptLeftBehind, takeBack } from './takeBack'

const NOT_SENT = 'Your message was not sent. It is still in the message box.'
const SERVER_ERROR = 500

/** Sends what the learner said, and finds out what became of it (012 data-model §6). */
export async function tryToSay(
  session: GuidedSession,
  turn: LearnerTurn,
  outcome: AttemptOutcome
): Promise<void> {
  const { conversationId, now, change, isOpen } = session
  const { state } = now()
  if (!state || !isOpen() || !guidedScreen(now()).canSend) return outcome.onRefused()
  const attempt = attemptFrom(turn, state.round, now().redoneMessageId ?? undefined)
  const { attempt_id: id, content } = attempt
  const latestBefore = state.latest_learner_message_id ?? 0
  change((moment) => withRequest(withAttempt(moment, { attemptId: id, content }), 'check'))
  outcome.onSaved()
  const error = await sendAttempt(conversationId, attempt)
    .then((answer) => learn(session, answer))
    .catch((reason: Error) => reason)
  if (isOpen()) await settle(session, { id, latestBefore, outcome }, error)
}

async function settle(
  session: GuidedSession,
  sent: SentAttempt,
  error: Error | void
): Promise<void> {
  const isTakenBack = () => session.now().droppedAttemptIds.includes(sent.id)
  if (isTakenBack()) return
  const refusal = isRefusal(error) ? error.message : null
  if (refusal !== null) giveBack(session, sent, refusal)
  // Also after a refusal: the state says what has changed, and has the round to send next.
  const isKnown = !error || (await refresh(session))
  if (!session.isOpen() || isTakenBack()) return
  if (!isKnown) return loseTrack(session, refusal === null ? sent : null)
  if (refusal === null && !hasArrived(session, sent)) giveBack(session, sent, NOT_SENT)
  session.change((moment) => withoutRequest(moment, 'check'))
  await follow(session)
}

function giveBack(session: GuidedSession, { outcome }: SentAttempt, reason: string): void {
  const { change, showError } = session
  change(withoutAttempt)
  outcome.onReturned()
  showError(reason)
}

/** `sent` is null if its words are back in the box already. */
function loseTrack(session: GuidedSession, sent: SentAttempt | null): void {
  sent?.outcome.onReturned()
  session.unsettled.current = sent
  showUnknown(session)
}

const showUnknown = ({ change }: GuidedSession): void =>
  change((moment) => withFailure(withoutRequest(moment, 'check'), 'state', CONNECTION_LOST_UNSENT))

/** Retry after a read that failed. */
export async function readStateAgain(session: GuidedSession): Promise<void> {
  const { now, change, isOpen } = session
  const message = now().failures.state ?? CONNECTION_LOST
  change((moment) => withRequest(moment, 'state'))
  const isKnown = await refresh(session)
  if (!isOpen()) return
  if (!isKnown) return change((moment) => withFailure(moment, 'state', message))
  change((moment) => withoutRequest(moment, 'state'))
  settleUnknown(session)
  const leftBehind = attemptLeftBehind(session)
  if (leftBehind) return takeBack(session, [leftBehind], message)
  await follow(session)
}

function settleUnknown(session: GuidedSession): void {
  const sent = session.unsettled.current
  session.unsettled.current = null
  if (!sent) return
  if (hasArrived(session, sent)) return sent.outcome.onFound()
  session.change(withoutAttempt)
  session.showError(NOT_SENT)
}

function hasArrived({ now }: GuidedSession, { id, latestBefore }: SentAttempt): boolean {
  const { state } = now()
  const hasJoined = (state?.latest_learner_message_id ?? 0) > latestBefore
  return hasJoined || state?.attempt?.attempt_id === id
}

/** A server that broke down may have stored the attempt, so only a clear no counts. */
const isRefusal = (error: Error | void): error is RefusedError =>
  error instanceof RefusedError && error.status < SERVER_ERROR
