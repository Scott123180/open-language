import { warmSession, type ReplyEnd } from '../../services/api'
import { CONNECTION_LOST } from '../../services/connection'
import {
  LineFailedError,
  prepareGoal,
  RefusedError,
  resumeGuided,
  streamPartnerLine,
  type NextStep,
} from '../../services/guidedApi'
import { nextToDo, currentStep } from '../../services/guidedRedo'
import {
  withFailure,
  withFirstWords,
  withoutRequest,
  withPartnerLine,
  withRequest,
} from '../../services/guidedScreen'
import { learn, refresh, type GuidedSession } from './guidedSession'

const OPENING_FAILED = 'The conversation could not be started.'
const GOAL_FAILED = 'Your next goal could not be loaded. The conversation is saved.'
const READ_AGAIN_AFTER_MS = 1000
const READS_FOR_ANOTHER_REPLY = 10
/** So many in a row, and the learner is told. */
const FAILED_READS_OF_A_CHECK = 3
/** A lost connection is followed by one more try, and then by Retry. */
const GOAL_TRIES = 2
const CONFLICT = 409
const PROVIDER_UNAVAILABLE = 503

type Step = (session: GuidedSession) => Promise<void>
type LineRequest = 'opening' | 'reply'

/** The endpoint for each line, which is also what `next_step` says until the line is there. */
const LINES = { opening: 'open', reply: 'reply' } as const

/**
 * Does what the saved conversation waits for, unless that is the learner, or somebody does it. So
 * every request may call it when it ends, also one that was overtaken.
 */
export async function follow(session: GuidedSession): Promise<void> {
  const step = nextToDo(session.now())
  if (step && session.isOpen()) await STEPS[step]?.(session)
}

/** Loads the chat as it was left. The resume comes first: it may drop an unfinished redo. */
export async function openPage(session: GuidedSession): Promise<void> {
  const { conversationId, change, now, isOpen } = session
  change((moment) => withRequest(moment, 'resume'))
  const error = await resumeGuided(conversationId)
    .then((state) => learn(session, state))
    .catch((reason: Error) => reason)
  if (!isOpen()) return
  if (error) return change((moment) => withFailure(moment, 'resume', refusalOr(error)))
  change((moment) => withoutRequest(moment, 'resume'))
  if (now().state?.next_step === 'answer') void warmSession(conversationId)
  await follow(session)
}

export const bringOpening: Step = (session) => bringLine(session, 'opening')

export const bringReply: Step = async (session) => {
  // A goal that was just met stands in for the waiting bubble.
  if (!session.now().metGoal) session.transcript.addWaitingReply()
  await bringLine(session, 'reply')
}

async function bringLine(session: GuidedSession, request: LineRequest): Promise<void> {
  const { conversationId, change, isOpen } = session
  change((moment) => withRequest(moment, request))
  const hear = (token: string) => isOpen() && showToken(session, token)
  const end = await streamPartnerLine(conversationId, LINES[request], hear).catch(
    (error: Error) => error
  )
  if (!isOpen()) return
  if (!(end instanceof Error)) return finishLine(session, request, end)
  if (isConflict(end)) return waitForOtherLine(session, request, end)
  failLine(session, request, end)
}

function showToken({ change, transcript }: GuidedSession, token: string): void {
  change(withFirstWords)
  transcript.appendToken(token)
}

async function finishLine(
  session: GuidedSession,
  request: LineRequest,
  { message_id }: ReplyEnd
): Promise<void> {
  const { change, transcript, lastShownId, audio } = session
  change((moment) => withoutRequest(moment, request))
  if (message_id === null) return catchUp(session)
  transcript.finishReply(message_id)
  lastShownId.current = message_id
  audio.speak(message_id)
  change((moment) => withPartnerLine(moment, message_id))
  await follow(session)
}

/** The reply came too late and was not stored: the saved conversation has moved on. */
async function catchUp(session: GuidedSession): Promise<void> {
  session.transcript.dropReply()
  const isKnown = await refresh(session)
  if (!session.isOpen()) return
  if (isKnown) return follow(session)
  showUnknown(session)
}

/** Another tab, or this one before a reload, is getting the line, or has it already. */
async function waitForOtherLine(
  session: GuidedSession,
  request: LineRequest,
  refusal: Error
): Promise<void> {
  const { now, change, isOpen } = session
  for (let read = 0; read < READS_FOR_ANOTHER_REPLY && isOpen(); read++) {
    await refresh(session)
    if (now().state?.next_step !== LINES[request]) {
      session.transcript.dropReply()
      change((moment) => withoutRequest(moment, request))
      return follow(session)
    }
    await pause()
  }
  if (isOpen()) failLine(session, request, refusal)
}

/** Nothing of the line was stored, so the part that was shown goes too. */
function failLine(session: GuidedSession, request: LineRequest, error: Error): void {
  const reason = providerMessage(error)
  const message =
    request === 'opening' ? withReason(OPENING_FAILED, reason) : reason || refusalOr(error)
  session.transcript.dropReply()
  session.change((moment) => withFailure(moment, request, message))
}

export async function bringGoal(session: GuidedSession): Promise<void> {
  const { now, change, isOpen } = session
  const lineId = now().state?.last_message_id
  const isStillDue = () =>
    now().state?.last_message_id === lineId && currentStep(now()) !== 'none' && !now().state?.goal
  change((moment) => withRequest(moment, 'goal'))
  let failure: string | null = null
  for (let tries = 0; tries < GOAL_TRIES && failure === null; tries++) {
    failure = await askForGoal(session)
    if (!isOpen()) return
    if (!isStillDue()) return endGoal(session, lineId)
  }
  change((moment) => withFailure(moment, 'goal', failure ?? GOAL_FAILED))
}

/** A newer line may have asked for a goal of its own meanwhile. */
async function endGoal(session: GuidedSession, lineId?: number | null): Promise<void> {
  const { now, change } = session
  const isLatestLine = now().state?.last_message_id === lineId
  if (isLatestLine) change((moment) => withoutRequest(moment, 'goal'))
  await follow(session)
}

/** Returns why there is no goal, or null if the state tells what to do. */
async function askForGoal(session: GuidedSession): Promise<string | null> {
  try {
    await learn(session, await prepareGoal(session.conversationId))
    return null
  } catch (error) {
    const isRefused = error instanceof RefusedError && !isConflict(error)
    if (isRefused) return withReason(GOAL_FAILED, providerMessage(error))
    return (await refresh(session)) ? null : GOAL_FAILED
  }
}

/** Nobody here waits for the check, so its result has to be looked for. */
async function watchCheck(session: GuidedSession): Promise<void> {
  const { now, change, isOpen } = session
  let failures = 0
  change((moment) => withRequest(moment, 'look'))
  while (isOpen() && currentStep(now()) === 'check' && failures < FAILED_READS_OF_A_CHECK) {
    await pause()
    if (isOpen()) failures = (await refresh(session)) ? 0 : failures + 1
  }
  change((moment) => withoutRequest(moment, 'look'))
  if (failures === FAILED_READS_OF_A_CHECK) return showUnknown(session)
  await follow(session)
}

const showUnknown = ({ change }: GuidedSession): void =>
  change((moment) => withFailure(moment, 'state', CONNECTION_LOST))

const STEPS: Partial<Record<NextStep, Step>> = {
  open: bringOpening,
  reply: bringReply,
  goal: bringGoal,
  check: watchCheck,
}

const pause = () => new Promise((resolve) => setTimeout(resolve, READ_AGAIN_AFTER_MS))

const isConflict = (error: Error): boolean =>
  error instanceof RefusedError && error.status === CONFLICT

/** What the provider says about its own failure, which tells the learner what to do. */
export function providerMessage(error: Error): string {
  const isUnavailable = error instanceof RefusedError && error.status === PROVIDER_UNAVAILABLE
  return isUnavailable || error instanceof LineFailedError ? error.message : ''
}

export const withReason = (sentence: string, reason: string): string =>
  reason ? `${sentence} ${reason}` : sentence

/** What the server said, unless it was never reached. */
export const refusalOr = (error: Error): string =>
  error instanceof RefusedError ? error.message : CONNECTION_LOST
