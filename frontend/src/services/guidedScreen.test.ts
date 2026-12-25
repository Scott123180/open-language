import { describe, expect, it } from 'vitest'
import {
  ANSWERING,
  goalOf,
  guidedState,
  JOINED,
  JOINED_BEFORE,
  TICKETS,
  withHints,
} from '../hooks/guided/guidedStates.test.utils'
import {
  ENDED_SCREEN,
  guidedScreen,
  isOutdated,
  NOTHING_YET,
  withAnswer,
  withAttempt,
  withFailure,
  withFirstWords,
  withoutAttempt,
  withPartnerLine,
  withRequest,
  type GuidedMoment,
} from './guidedScreen'

const momentOf = (state = ANSWERING): GuidedMoment => withAnswer(NOTHING_YET, state)
const HINT = { label: 'Hint', isWaiting: false, message: null }
const OFF = { isBoxOn: false, canSend: false }
const ON = { isBoxOn: true, canSend: true }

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
      card: { kind: 'goal', goal: TICKETS, isMet: false, notice: null, hint: HINT },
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

    const card = { kind: 'goal', goal: TICKETS, isMet: true, notice: null, hint: null }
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
    const card = { kind: 'goal', goal: TICKETS, isMet: false, notice, hint: HINT }
    expect(guidedScreen(moment)).toEqual({ card, isBoxOn: true, canSend: false })
  })

  it('State unknown without a goal still offers Retry', () => {
    const moment = withFailure(momentOf(JOINED_BEFORE), 'state', 'The connection was lost.')

    const card = { kind: 'failed', message: 'The connection was lost.', retry: 'state' }
    expect(guidedScreen(moment).card).toEqual(card)
  })

  it('keeps Send off while the state is read again', () => {
    const moment = withRequest(withFailure(momentOf(), 'state', 'Lost.'), 'state')

    const card = { kind: 'goal', goal: TICKETS, isMet: false, notice: null, hint: HINT }
    expect(guidedScreen(moment)).toEqual({ card, isBoxOn: true, canSend: false })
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
    const sent = withAttempt(momentOf())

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

    expect(hintOf(moment)).toEqual({ label, isWaiting: false, message: null })
  })

  it('Hint wait: the learner can still answer (G2.3)', () => {
    const moment = withRequest(momentOf(), 'hint')

    expect(hintOf(moment)).toEqual({ label: 'Hint', isWaiting: true, message: 'Preparing a hint…' })
    expect(guidedScreen(moment)).toMatchObject(ON)
  })

  it('Hint failed: the goal stays, and can be answered', () => {
    const moment = withFailure(momentOf(), 'hint', FAILED)

    expect(hintOf(moment)).toEqual({ label: 'Hint', isWaiting: false, message: FAILED })
    expect(guidedScreen(moment)).toMatchObject({ card: { goal: TICKETS }, ...ON })
  })

  it('are offered while an attempt is checked, but not once the goal is met', () => {
    expect(hintOf(momentOf({ ...ANSWERING, next_step: 'check' }))).toMatchObject({ label: 'Hint' })
    expect(hintOf(momentOf(JOINED))).toBeNull()
  })

  it('leave nothing behind for another goal', () => {
    const next = { ...ANSWERING, goal: goalOf(9, 'Say goodbye.'), state_number: 9 }

    for (const moment of [
      withRequest(momentOf(), 'hint'),
      withFailure(momentOf(), 'hint', FAILED),
    ]) {
      expect(hintOf(withAnswer(moment, next))).toEqual(HINT)
    }
  })
})
