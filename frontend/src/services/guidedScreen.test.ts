import { describe, expect, it } from 'vitest'
import {
  ANSWERING,
  attemptOf,
  CHECKING,
  FAILED_CHECK,
  goalOf,
  guidedState,
  JOINED,
  JOINED_BEFORE,
  MISSED,
  NATIVE,
  NEARLY,
  TICKETS,
  WINDOW,
  withHints,
} from '../hooks/guided/guidedStates.test.utils'
import { withHintFailure, withHintRequest } from './guidedHints'
import { withSwapFailure, withSwapRequest } from './guidedSwap'
import { nextToDo, summaryRevision, withoutRedo, withRedo, withRewritten } from './guidedRedo'
import {
  ENDED_SCREEN,
  guidedScreen,
  isOutdated,
  NOTHING_YET,
  screenText,
  withAnswer,
  withAttempt,
  withFailure,
  withFirstWords,
  withoutAttempt,
  withoutDroppedAttempt,
  withPartnerLine,
  withRequest,
  type GuidedMoment,
} from './guidedScreen'

const momentOf = (state = ANSWERING): GuidedMoment => withAnswer(NOTHING_YET, state)
const HINT = { label: 'Hint', isWaiting: false, isOff: false, message: null }
const SWAP = { isWaiting: false, isOff: false, message: null }
const OFF = { attempt: null, isBoxOn: false, canSend: false, isRedoing: false }
const ON = { isBoxOn: true, canSend: true }
const PLAIN = { attempt: null, isRedoing: false }

describe('guidedScreen — one row of ui-state §4 each', () => {
  it('shows nothing before the state is known', () => {
    expect(guidedScreen(withRequest(NOTHING_YET, 'resume'))).toEqual({ card: null, ...OFF })
  })

  it('offers Retry when the state could not be loaded', () => {
    const { card } = guidedScreen(withFailure(NOTHING_YET, 'resume', 'The connection was lost.'))

    expect(card).toEqual({ kind: 'failed', message: 'The connection was lost.', retry: 'resume' })
  })

  it('Opening', () => {
    const moment = withRequest(momentOf(guidedState()), 'opening')

    const card = { kind: 'waiting', text: 'Starting the conversation…' }
    expect(guidedScreen(moment)).toEqual({ card, ...OFF })
  })

  it('Opening line arriving', () => {
    const moment = withFirstWords(withRequest(momentOf(guidedState()), 'opening'))

    expect(guidedScreen(moment)).toEqual({ card: null, ...OFF })
  })

  it('Opening failed', () => {
    const moment = withFailure(momentOf(guidedState()), 'opening', 'Could not start.')

    const card = { kind: 'failed', message: 'Could not start.', retry: 'opening' }
    expect(guidedScreen(moment)).toEqual({ card, ...OFF })
  })

  it('the goal', () => {
    expect(guidedScreen(momentOf())).toEqual({
      card: {
        kind: 'goal',
        goal: TICKETS,
        isMet: false,
        notice: null,
        hint: HINT,
        swap: SWAP,
        decision: null,
      },
      ...PLAIN,
      ...ON,
    })
  })

  it('an attempt on its way keeps the goal, with the box off', () => {
    const { card, ...box } = guidedScreen(withRequest(momentOf(), 'check'))

    expect(card).toMatchObject({ kind: 'goal', goal: TICKETS })
    expect(box).toEqual(OFF)
  })

  it('an attempt that is still being checked keeps the goal, with the box off', () => {
    const { card, ...box } = guidedScreen(momentOf({ ...ANSWERING, next_step: 'check' }))

    expect(card).toMatchObject({ kind: 'goal', goal: TICKETS })
    expect(box).toEqual(OFF)
  })

  it('an attempt that awaits a decision can be followed by a new one', () => {
    expect(guidedScreen(momentOf({ ...ANSWERING, next_step: 'decide' }))).toMatchObject(ON)
  })

  it('Goal wait', () => {
    const moment = withRequest(momentOf(guidedState({ next_step: 'goal' })), 'goal')

    const card = { kind: 'waiting', text: 'Preparing your next goal…' }
    expect(guidedScreen(moment)).toEqual({ card, ...OFF })
  })

  it('G13', () => {
    const moment = withFailure(momentOf(guidedState({ next_step: 'goal' })), 'goal', 'No goal.')

    const card = { kind: 'failed', message: 'No goal.', retry: 'goal' }
    expect(guidedScreen(moment)).toEqual({ card, ...OFF })
  })

  it('G10: the goal that was just met, while no word of the reply is there', () => {
    const moment = withRequest(momentOf(JOINED), 'reply')

    const card = {
      kind: 'goal',
      goal: TICKETS,
      isMet: true,
      notice: null,
      hint: null,
      swap: null,
      decision: null,
    }
    expect(guidedScreen(moment)).toEqual({ card, ...OFF })
  })

  it('Reply wait, on a reopened chat', () => {
    const moment = withRequest(momentOf(JOINED_BEFORE), 'reply')

    expect(guidedScreen(moment)).toEqual({ card: null, ...OFF })
  })

  it('shows no met goal after Continue', () => {
    const moment = withRequest(momentOf({ ...JOINED, outcomes: { 2: 'continued' } }), 'reply')

    expect(guidedScreen(moment).card).toBeNull()
  })

  it('G11: the reply takes the place of the met goal', () => {
    const moment = withFirstWords(withRequest(momentOf(JOINED), 'reply'))

    expect(guidedScreen(moment)).toEqual({ card: null, ...OFF })
  })

  it('Reply failed', () => {
    const moment = withFailure(momentOf(JOINED), 'reply', 'Ollama is not running.')

    const card = { kind: 'failed', message: 'Ollama is not running.', retry: 'reply' }
    expect(guidedScreen(moment)).toEqual({ card, ...OFF })
  })

  it('State unknown: as before, with Retry, the box on and Send off', () => {
    const moment = withFailure(momentOf(), 'state', 'The connection was lost.')

    const notice = { message: 'The connection was lost.', retry: 'state' }
    const card = {
      kind: 'goal',
      goal: TICKETS,
      isMet: false,
      notice,
      hint: { ...HINT, isOff: true },
      swap: { ...SWAP, isOff: true },
      decision: null,
    }
    expect(guidedScreen(moment)).toEqual({ card, ...PLAIN, isBoxOn: true, canSend: false })
  })

  it('State unknown without a goal still offers Retry', () => {
    const moment = withFailure(momentOf(JOINED_BEFORE), 'state', 'The connection was lost.')

    const card = { kind: 'failed', message: 'The connection was lost.', retry: 'state' }
    expect(guidedScreen(moment).card).toEqual(card)
  })

  it('keeps Send off while the state is read again', () => {
    const moment = withRequest(withFailure(momentOf(), 'state', 'Lost.'), 'state')

    const card = {
      kind: 'goal',
      goal: TICKETS,
      isMet: false,
      notice: null,
      hint: { ...HINT, isOff: true },
      swap: { ...SWAP, isOff: true },
      decision: null,
    }
    expect(guidedScreen(moment)).toEqual({ card, ...PLAIN, isBoxOn: true, canSend: false })
  })

  it('Ended', () => {
    expect(guidedScreen(momentOf(guidedState({ next_step: 'none' })))).toEqual(ENDED_SCREEN)
    expect(ENDED_SCREEN).toEqual({ card: null, ...OFF })
  })
})

describe('guidedScreen — from one moment to the next', () => {
  it.each([
    ['state_number', { state_number: 1 }],
    ['last_message_id', { last_message_id: 0 }],
  ])('knows an answer with a lower %s as outdated', (_name, lower) => {
    expect(isOutdated({ ...ANSWERING, ...lower }, ANSWERING)).toBe(true)
  })

  it('does not take an equal or newer answer for outdated', () => {
    expect(isOutdated(ANSWERING, ANSWERING)).toBe(false)
    expect(isOutdated({ ...ANSWERING, state_number: 9 }, ANSWERING)).toBe(false)
    expect(isOutdated(ANSWERING, null)).toBe(false)
  })

  it('asks for a goal once the partner has spoken', () => {
    const { state } = withPartnerLine(momentOf(JOINED), 3)

    expect(state).toMatchObject({ next_step: 'goal', goal: null, last_message_id: 3 })
  })

  it('drops the met goal when the reply turns out to be there already', () => {
    const due = { ...JOINED_BEFORE, next_step: 'goal' as const, last_message_id: 3 }

    const { card } = guidedScreen(withAnswer(momentOf(JOINED), due))

    expect(card).toMatchObject({ kind: 'waiting' })
  })

  describe('an attempt whose answer was lost', () => {
    const sent = withAttempt(momentOf(), { attemptId: 'a2', content: 'Quiero dos billetes' })

    it('is just met when a later read shows that it joined', () => {
      expect(withAnswer(sent, JOINED_BEFORE).metGoal).toBe(TICKETS)
    })

    it('is not, when it went back in the box before', () => {
      expect(withAnswer(withoutAttempt(sent), JOINED_BEFORE).metGoal).toBeNull()
    })

    it('is not, when the learner went on without meeting the goal', () => {
      const continued = { ...JOINED_BEFORE, outcomes: { 2: 'continued' as const } }
      expect(withAnswer(sent, continued).metGoal).toBeNull()
    })

    it('is met once: a further read changes nothing', () => {
      const met = withAnswer(sent, JOINED_BEFORE)
      const replied = withFirstWords(met)
      expect(withAnswer(replied, JOINED_BEFORE).metGoal).toBeNull()
    })
  })

  it('forgets a failure when the request is made again', () => {
    const failed = withFailure(momentOf(guidedState({ next_step: 'goal' })), 'goal', 'No goal.')

    expect(guidedScreen(withRequest(failed, 'goal')).card).toMatchObject({ kind: 'waiting' })
  })

  it('shows a new goal as soon as it is known', () => {
    const next = { ...ANSWERING, goal: goalOf(9, 'Ask for the price.'), state_number: 8 }

    expect(guidedScreen(withAnswer(momentOf(), next)).card).toMatchObject({ goal: { id: 9 } })
  })
})

describe('guidedScreen — hints (012 FR-046, FR-051)', () => {
  const hintOf = (moment: GuidedMoment) => {
    const { card } = guidedScreen(moment)
    return card?.kind === 'goal' ? card.hint : undefined
  }
  const FAILED = 'The hint could not be loaded. Please try again.'

  it.each([
    [0, 'Hint'],
    [1, 'Next hint: how it starts'],
    [2, 'Next hint: full phrase'],
    [3, null],
  ] as const)('with %i open, offers: %s', (opened, label) => {
    const moment = momentOf({ ...ANSWERING, goal: withHints(TICKETS, opened) })

    expect(hintOf(moment)).toEqual({ label, isWaiting: false, isOff: false, message: null })
  })

  it('Hint wait: the learner can still answer (G2.3)', () => {
    const moment = withHintRequest(momentOf(), TICKETS.id)

    expect(hintOf(moment)).toEqual({
      label: 'Hint',
      isWaiting: true,
      isOff: true,
      message: 'Preparing a hint…',
    })
    expect(guidedScreen(moment)).toMatchObject(ON)
  })

  it('Hint failed: the goal stays, and can be answered', () => {
    const moment = withHintFailure(momentOf(), TICKETS.id, FAILED)

    expect(hintOf(moment)).toEqual({
      label: 'Hint',
      isWaiting: false,
      isOff: false,
      message: FAILED,
    })
    expect(guidedScreen(moment)).toMatchObject({ card: { goal: TICKETS }, ...ON })
  })

  it('are offered while an attempt is checked, but not once the goal is met', () => {
    expect(hintOf(momentOf({ ...ANSWERING, next_step: 'check' }))).toMatchObject({ label: 'Hint' })
    expect(hintOf(momentOf(JOINED))).toBeNull()
  })

  it('leave nothing behind for another goal', () => {
    const next = { ...ANSWERING, goal: goalOf(9, 'Say goodbye.'), state_number: 9 }

    for (const moment of [
      withHintRequest(momentOf(), TICKETS.id),
      withHintFailure(momentOf(), TICKETS.id, FAILED),
    ]) {
      expect(hintOf(withAnswer(moment, next))).toEqual(HINT)
    }
  })
})

describe('guidedScreen — an attempt (012 ui-state §4)', () => {
  const words = { content: 'Quiero dos billetes' }
  const decisionOf = (moment: GuidedMoment) => {
    const { card } = guidedScreen(moment)
    return card?.kind === 'goal' ? card.decision : undefined
  }

  it('G7: shows the words that are on their way, before the server knows them', () => {
    const moment = withRequest(
      withAttempt(momentOf(), { attemptId: 'a2', content: 'Quiero dos billetes' }),
      'check'
    )

    expect(guidedScreen(moment)).toMatchObject({
      attempt: { ...words, isChecking: true },
      ...{ isBoxOn: false, canSend: false, card: { goal: TICKETS, decision: null } },
    })
  })

  it('G7: shows an attempt that is checked for a reopened chat', () => {
    expect(guidedScreen(momentOf(CHECKING))).toMatchObject({
      attempt: { ...words, isChecking: true },
      ...{ isBoxOn: false, canSend: false },
    })
  })

  it('G8: names what is missing, marks it, and can be followed by a new attempt', () => {
    const moment = momentOf(MISSED)

    expect(decisionOf(moment)).toEqual({
      ...{ attemptId: 'a1', kind: 'missed', feedback: NEARLY, ...words },
      marks: [{ start: 45, end: 61 }],
    })
    expect(guidedScreen(moment)).toMatchObject({ attempt: { ...words, isChecking: false }, ...ON })
  })

  it.each([
    ['native', NATIVE],
    ['failed', FAILED_CHECK],
  ] as const)('%s: tells so, and marks nothing', (kind, state) => {
    const { feedback } = state.attempt!

    expect(decisionOf(momentOf(state))).toMatchObject({ kind, feedback, marks: [] })
    expect(guidedScreen(momentOf(state))).toMatchObject(ON)
  })

  it('a new attempt takes the place of the missed one, and of what was said about it', () => {
    const moment = withRequest(
      withAttempt(momentOf(MISSED), { attemptId: 'a2', content: 'Mañana' }),
      'check'
    )

    expect(guidedScreen(moment).attempt).toEqual({ content: 'Mañana', isChecking: true })
    expect(decisionOf(moment)).toBeNull()
  })

  it('a hint that overtakes the check does not bring the missed one back', () => {
    const sent = withRequest(
      withAttempt(momentOf(MISSED), { attemptId: 'a2', content: 'Mañana' }),
      'check'
    )
    const moment = withAnswer(sent, { ...MISSED, state_number: 5 })

    expect(guidedScreen(moment).attempt).toEqual({ content: 'Mañana', isChecking: true })
  })

  it('is not shown beside the message that it has become', () => {
    const sent = withRequest(
      withAttempt(momentOf(), { attemptId: 'a2', content: 'Quiero dos billetes' }),
      'check'
    )

    expect(guidedScreen(withAnswer(sent, JOINED_BEFORE)).attempt).toBeNull()
  })

  it('G10: a poll that finds the attempt accepted shows that the goal was met', () => {
    const { card } = guidedScreen(withAnswer(momentOf(CHECKING), JOINED_BEFORE))

    expect(card).toMatchObject({ kind: 'goal', isMet: true })
  })

  it('After Try again: the goal alone, with Send off until that is known', () => {
    const waiting = withRequest(withoutDroppedAttempt(momentOf(MISSED), 'a1'), 'drop')

    expect(guidedScreen(waiting)).toMatchObject({
      ...{ attempt: null, isBoxOn: true, canSend: false },
      card: { goal: TICKETS, decision: null, hint: HINT },
    })
    // Another request may still tell of it.
    const { attempt } = guidedScreen(withAnswer(waiting, { ...MISSED, state_number: 5 }))
    expect(attempt).toBeNull()
  })

  it('while Continue is answered, keeps what is shown, with the box off', () => {
    const moment = withRequest(momentOf(MISSED), 'continue')

    expect(guidedScreen(moment)).toMatchObject({ isBoxOn: false, canSend: false })
    expect(decisionOf(moment)).toMatchObject({ kind: 'missed' })
  })

  it('State unknown: keeps the attempt, but says nothing of a check and offers only Retry', () => {
    const checking = guidedScreen(withFailure(momentOf(CHECKING), 'state', 'Lost.'))
    const missed = withFailure(momentOf(MISSED), 'state', 'Lost.')

    expect(checking.attempt).toEqual({ ...words, isChecking: false })
    expect(decisionOf(missed)).toBeNull()
    expect(guidedScreen(missed).card).toMatchObject({ notice: { retry: 'state' } })
  })

  it('offers no Hint beside the decision, but still says that one is being made', () => {
    const hintOf = (moment: GuidedMoment) => {
      const { card } = guidedScreen(moment)
      return card?.kind === 'goal' ? card.hint : undefined
    }

    expect(hintOf(momentOf(MISSED))).toMatchObject({ label: null, message: null })
    expect(hintOf(withHintRequest(momentOf(MISSED), TICKETS.id))).toMatchObject({
      ...{ label: null, message: 'Preparing a hint…' },
    })
    expect(
      hintOf(withHintFailure(momentOf(MISSED), TICKETS.id, 'Please try again.'))
    ).toMatchObject({
      message: null,
    })
  })

  it.each([
    ['the check', momentOf(CHECKING), 'Checking your meaning…'],
    ['the feedback', momentOf(MISSED), NEARLY],
    ['the goal', momentOf(), `You want to say: ${TICKETS.text}`],
  ])('is told in words: %s', (_name, moment, text) => {
    expect(screenText(guidedScreen(moment))).toBe(text)
  })

  it('takes the words of an attempt from wherever it was sent', () => {
    const other = { ...MISSED, attempt: attemptOf({ content: 'Hola', state: 'missed' }) }

    expect(guidedScreen(momentOf(other)).attempt?.content).toBe('Hola')
  })
})

describe('guidedScreen — a hint while the state is unknown (review of 5B)', () => {
  it('can be asked for again only once the state was read', () => {
    const unknown = withFailure(momentOf(), 'state', 'Lost.')

    expect(guidedScreen(unknown).card).toMatchObject({ hint: { label: 'Hint', isOff: true } })
  })
})

describe('guidedScreen — a redo (012 FR-064, FR-065; G11.4)', () => {
  const ANSWERED = withHints(TICKETS, 2)
  const NEWER = guidedState({
    ...{ next_step: 'answer', goal: WINDOW, answered_goal: ANSWERED, outcomes: { 2: 'met' } },
    ...{ latest_learner_message_id: 2, last_message_id: 3, state_number: 6 },
  })
  const GOAL_DUE = { ...NEWER, next_step: 'goal' as const, goal: null }
  const UNANSWERED = { ...GOAL_DUE, next_step: 'reply' as const, last_message_id: 2 }
  const redoAttempt = attemptOf({ state: 'missed', feedback: NEARLY, replaces_message_id: 2 })
  const REDO_MISSED = {
    ...{ ...NEWER, next_step: 'decide' as const, state_number: 8, attempt: redoAttempt },
  }
  const redoing = (state = NEWER) => withRedo(momentOf(state))

  it.each([
    ['is showing', NEWER],
    ['is being made', GOAL_DUE],
  ])(
    'brings back the goal that was answered, with its hints, while the newer one %s',
    (_n, state) => {
      expect(guidedScreen(redoing(state))).toMatchObject({
        card: { goal: ANSWERED, hint: { label: 'Next hint: full phrase' }, isMet: false },
        ...ON,
        isRedoing: true,
      })
    }
  )

  it('does so too when the reply failed', () => {
    const failed = withFailure(momentOf(UNANSWERED), 'reply', 'No reply.')

    expect(guidedScreen(withRedo(failed))).toMatchObject({ card: { goal: ANSWERED }, ...ON })
  })

  it('G7 and G8: the new version is checked and judged with the answered goal', () => {
    const sent = withAttempt(redoing(), { attemptId: 'a1', content: 'Quiero dos billetes' })
    const checking = guidedScreen(withRequest(sent, 'check'))
    const missed = guidedScreen(withAnswer(sent, REDO_MISSED))

    expect(checking).toMatchObject({ card: { goal: ANSWERED }, isBoxOn: false, isRedoing: true })
    expect(missed).toMatchObject({
      ...{ card: { goal: ANSWERED, decision: { feedback: NEARLY } }, isRedoing: true },
      ...ON,
    })
  })

  it('keeps a hint that is made for the newer goal away from the answered one', () => {
    const moment = withRedo(withHintRequest(momentOf(NEWER), WINDOW.id))

    expect(guidedScreen(moment).card).toMatchObject({ hint: { isWaiting: false, isOff: false } })
    expect(guidedScreen(withoutRedo(moment)).card).toMatchObject({
      hint: { isWaiting: true, message: 'Preparing a hint…' },
    })
  })

  describe('Cancel shows what the server has now', () => {
    const cancelled = (moment: GuidedMoment) =>
      withRequest(withoutDroppedAttempt(withoutRedo(moment), 'a1'), 'drop')

    it('the newer goal, with Send off until the attempt is gone', () => {
      expect(guidedScreen(cancelled(withAnswer(redoing(), REDO_MISSED)))).toMatchObject({
        ...{ card: { goal: WINDOW, decision: null }, attempt: null, isRedoing: false },
        ...{ isBoxOn: true, canSend: false },
      })
    })

    it('that it is being made', () => {
      const moment = withAnswer(redoing(GOAL_DUE), { ...REDO_MISSED, goal: null })

      expect(guidedScreen(cancelled(moment))).toMatchObject({
        ...{ card: { kind: 'waiting' }, isBoxOn: false },
      })
    })

    it('that it could not be made, or that there is no reply', () => {
      const missed = { ...REDO_MISSED, goal: null }
      const goal = withFailure(redoing(GOAL_DUE), 'goal', 'No goal.')
      const reply = withFailure(redoing(UNANSWERED), 'reply', 'No reply.')
      const unanswered = { ...missed, last_message_id: 2 }

      expect(guidedScreen(cancelled(withAnswer(goal, missed))).card).toMatchObject({
        ...{ kind: 'failed', retry: 'goal' },
      })
      expect(guidedScreen(cancelled(withAnswer(reply, unanswered))).card).toMatchObject({
        ...{ kind: 'failed', retry: 'reply' },
      })
    })
  })

  it('ends when its message is not the latest any more', () => {
    const replaced = {
      ...JOINED,
      latest_learner_message_id: 4,
      last_message_id: 4,
      state_number: 9,
    }

    expect(guidedScreen(withAnswer(redoing(), replaced)).isRedoing).toBe(false)
  })

  it('leaves a failure for the old line behind', () => {
    const failed = withFailure(redoing(GOAL_DUE), 'goal', 'No goal.')
    const replaced = { ...GOAL_DUE, latest_learner_message_id: 4, last_message_id: 5 }

    expect(guidedScreen(withAnswer(failed, replaced)).card).toMatchObject({ kind: 'waiting' })
  })

  describe('nextToDo', () => {
    it.each<[string, GuidedMoment, string | null]>([
      ['the goal that is due', momentOf(GOAL_DUE), 'goal'],
      ['nothing twice', withRequest(momentOf(GOAL_DUE), 'goal'), null],
      [
        'nothing that has failed: the learner has Retry',
        withFailure(momentOf(GOAL_DUE), 'goal', 'No.'),
        null,
      ],
      [
        'nothing while the state is unknown',
        withFailure(momentOf(GOAL_DUE), 'state', 'Lost.'),
        null,
      ],
      [
        'no look for an attempt that was taken back',
        withoutDroppedAttempt(momentOf(CHECKING), 'a1'),
        'answer',
      ],
    ])('names %s', (_name, moment, step) => {
      expect(nextToDo(moment)).toBe(step)
    })
  })

  describe('summaryRevision (FR-022)', () => {
    const rewritten = { ...UNANSWERED, latest_learner_message_id: 4, last_message_id: 4 }
    const moment = withRewritten(withAnswer(momentOf(NEWER), rewritten), 4)

    it('never changes without a redo', () => {
      expect(summaryRevision(momentOf(NEWER))).toBe(summaryRevision(momentOf(UNANSWERED)))
    })

    it('is null until the new reply is there, or has failed', () => {
      expect(summaryRevision(moment)).toBeNull()
      expect(summaryRevision(withPartnerLine(moment, 5))).toBe(4)
      expect(summaryRevision(withFailure(moment, 'reply', 'No reply.'))).toBe(4)
    })
  })
})

describe('guidedScreen — something else (012 FR-041, FR-043, FR-044; G12)', () => {
  const FINDING = 'Finding something else…'
  const SWAP_FAILED = 'Another goal could not be loaded. This one is still here.'
  const cardOf = (moment: GuidedMoment) => {
    const { card } = guidedScreen(moment)
    return card?.kind === 'goal' ? card : null
  }

  it('Swap wait: both buttons off, the box on, and one message', () => {
    const moment = withSwapRequest(withHintFailure(momentOf(), TICKETS.id, 'No hint.'), TICKETS.id)

    expect(cardOf(moment)).toMatchObject({
      goal: TICKETS,
      swap: { isWaiting: true, isOff: true, message: FINDING },
      hint: { isOff: true, message: null },
    })
    expect(guidedScreen(moment)).toMatchObject(ON)
  })

  it('Swap failed: the goal and its hints stay, and both can be asked for again', () => {
    const opened = momentOf({ ...ANSWERING, goal: withHints(TICKETS, 2) })
    const moment = withSwapFailure(withSwapRequest(opened, TICKETS.id), SWAP_FAILED)

    expect(cardOf(moment)).toMatchObject({
      goal: { hints_opened: 2 },
      swap: { isWaiting: false, isOff: false, message: SWAP_FAILED },
      hint: { isOff: false },
    })
    expect(cardOf(withHintRequest(moment, TICKETS.id))?.swap?.message).toBeNull()
  })

  it('is over once there is another goal', () => {
    const next = { ...ANSWERING, goal: WINDOW, state_number: 5 }
    const moment = withAnswer(withSwapRequest(momentOf(), TICKETS.id), next)

    expect(cardOf(moment)).toMatchObject({ goal: WINDOW, swap: SWAP })
  })

  it('an attempt drops it (FR-040)', () => {
    const swapping = withSwapRequest(momentOf(), TICKETS.id)
    const sent = withAttempt(swapping, { attemptId: 'a1', content: 'Hola' })

    expect(cardOf(withoutAttempt(sent))).toMatchObject({ swap: SWAP })
  })

  it.each([
    ['an attempt is checked', momentOf(CHECKING)],
    ['one is on its way', withRequest(momentOf(), 'check')],
    ['one is being taken back', withRequest(momentOf(), 'drop')],
    ['the state is unknown', withFailure(momentOf(), 'state', 'Lost.')],
  ])('shows, but is off, while %s', (_name, moment) => {
    expect(cardOf(moment)).toMatchObject({ swap: { isOff: true } })
  })

  it('is not offered beside a decision, on a met goal or in a redo (FR-064)', () => {
    const redoing = withRedo(
      momentOf({ ...ANSWERING, answered_goal: WINDOW, latest_learner_message_id: 2 })
    )

    for (const moment of [momentOf(MISSED), momentOf(JOINED), redoing]) {
      expect(cardOf(moment)).toMatchObject({ swap: null })
    }
  })
})
