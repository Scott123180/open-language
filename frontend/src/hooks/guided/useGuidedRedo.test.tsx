import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../services/api'
import * as guided from '../../services/guidedApi'
import {
  attemptOf,
  guidedState,
  NEARLY,
  TICKETS,
  WINDOW,
  withHints,
} from './guidedStates.test.utils'
import { useGuidedPractice } from './useGuidedPractice'

vi.mock('../../services/api')
vi.mock('../../services/guidedApi', async (original) => {
  const actual = await original<typeof guided>()
  let sent = 0
  return {
    ...actual,
    /** `a1` first, and then `a2`, `a3` … */
    attemptFrom: (...turn: Parameters<typeof guided.attemptFrom>) => ({
      ...actual.attemptFrom(...turn),
      attempt_id: `a${++sent}`,
    }),
    resetAttemptIds: () => (sent = 0),
    resumeGuided: vi.fn(),
    readGuided: vi.fn(),
    prepareGoal: vi.fn(),
    sendAttempt: vi.fn(),
    streamPartnerLine: vi.fn(),
    openHints: vi.fn(),
    continueAsSaid: vi.fn(),
    dropAttempt: vi.fn(),
    swapGoal: vi.fn(),
  }
})
const recorder = {
  startRecording: vi.fn(),
  stopRecording: vi.fn(),
  cancelRecording: vi.fn(),
  isRecording: false,
  error: null,
}
vi.mock('../useRecorder', () => ({ useRecorder: () => recorder }))

const messageOf = (id: number, role: api.Message['role'], content: string): api.Message => ({
  ...{ id, role, content, conversation_id: 7 },
  ...{ input_source: null, created_at: '2026-12-24T00:00:00Z', tts_audio_path: null },
})
const HELLO = messageOf(1, 'assistant', '¡Buenos días!')
const SAID = messageOf(2, 'user', 'Quiero dos billones')
const REPLY = messageOf(3, 'assistant', '¿Dos billones?')
const FIXED = 'Quiero dos billetes'
const SAVED = [HELLO, SAID, REPLY]
const REPLACED = [HELLO, messageOf(4, 'user', FIXED)]
const LOST = new TypeError('Failed to fetch')

const ANSWERED = withHints(TICKETS, 2)
const NEWER = guidedState({
  ...{ next_step: 'answer', goal: withHints(WINDOW, 1), answered_goal: ANSWERED },
  ...{ outcomes: { 2: 'met' }, latest_learner_message_id: 2, last_message_id: 3 },
  state_number: 6,
})
const GOAL_DUE = { ...NEWER, next_step: 'goal' as const, goal: null, state_number: 5 }
const UNANSWERED = { ...GOAL_DUE, next_step: 'reply' as const, last_message_id: 2, state_number: 4 }
const REDO_CHECKING = {
  ...{ ...NEWER, next_step: 'check' as const, state_number: 7 },
  attempt: attemptOf({ content: FIXED, replaces_message_id: 2 }),
}
const REDO_MISSED = {
  ...{ ...NEWER, next_step: 'decide' as const, state_number: 8 },
  attempt: attemptOf({ content: FIXED, state: 'missed', feedback: NEARLY, replaces_message_id: 2 }),
}
const CANCELLED = { ...NEWER, state_number: 9, round: 2 }
const REDONE = {
  ...{ ...UNANSWERED, state_number: 8, latest_learner_message_id: 4, last_message_id: 4 },
  outcomes: { 4: 'met' as const },
  joined: { message_id: 4, content: FIXED, withdrawn_message_ids: [2, 3] },
}
const REDONE_BEFORE = { ...REDONE, joined: null }
const LAST_GOAL = {
  ...{ ...NEWER, goal: { ...WINDOW, id: 9 }, outcomes: REDONE.outcomes, state_number: 12 },
  ...{ latest_learner_message_id: 4, last_message_id: 5 },
}

const mocked = {
  resume: vi.mocked(guided.resumeGuided),
  read: vi.mocked(guided.readGuided),
  goal: vi.mocked(guided.prepareGoal),
  attempt: vi.mocked(guided.sendAttempt),
  line: vi.mocked(guided.streamPartnerLine),
  hints: vi.mocked(guided.openHints),
  goOn: vi.mocked(guided.continueAsSaid),
  drop: vi.mocked(guided.dropAttempt),
  messages: vi.mocked(api.getMessages),
}

/** An answer that waits for the test. */
function held<T>() {
  let answer!: (value: T) => void
  let fail!: (error: Error) => void
  const promise = new Promise<T>((resolve, reject) => {
    answer = resolve
    fail = reject
  })
  return {
    promise,
    answer: (value: T) => act(async () => answer(value)),
    fail: (error: Error) => act(async () => fail(error)),
  }
}

const CONVERSATION = {
  ...{ id: 7, scenario_title: 'Buy a Train Ticket', status: 'active', is_guided: true },
  ...{ target_language: 'es', native_language: 'en' },
  ...{ target_language_name: 'Spanish', native_language_name: 'English' },
} as api.Conversation

const openChat = async (state: guided.GuidedState = NEWER) => {
  mocked.resume.mockResolvedValue(state)
  const { result } = renderHook(() => useGuidedPractice(CONVERSATION))
  await act(async () => {})
  const chat = () => result.current
  return {
    chat,
    screen: () => chat().screen,
    card: () => chat().screen.card,
    lines: () => chat().transcript.entries.map(({ content, status }) => [content, status]),
    announced: () => chat().announcer.announcement?.text,
    type: (text: string) => act(() => chat().box.setText(text)),
    redo: () => act(async () => chat().redo.open()),
    cancel: () => act(async () => chat().redo.cancel()),
    openHint: () => act(async () => chat().openHint()),
    retry: (request: 'state' | 'goal' | 'reply') => act(async () => chat().retry(request)),
    send: async (text: string) => {
      act(() => chat().box.setText(text))
      await act(async () => chat().box.submit())
    },
  }
}

/** A redo whose new version is on its way. */
const openRedo = async (state?: guided.GuidedState) => {
  const chat = await openChat(state)
  await chat.redo()
  return chat
}

const oneSecond = () => act(() => vi.advanceTimersByTimeAsync(1000))

beforeEach(() => {
  vi.resetAllMocks()
  ;(guided as unknown as { resetAttemptIds: () => void }).resetAttemptIds()
  vi.useFakeTimers()
  vi.mocked(api.getSettings).mockResolvedValue({
    review_before_sending: true,
  } as unknown as api.AppSettings)
  vi.mocked(api.getPracticeLanguages).mockResolvedValue([])
  mocked.messages.mockResolvedValue(SAVED)
  mocked.attempt.mockResolvedValue(REDONE)
  mocked.drop.mockResolvedValue(CANCELLED)
  mocked.line.mockImplementation(async (_id, _line, hear) => {
    hear('Muy bien.')
    return { message_id: 5 }
  })
  mocked.goal.mockResolvedValue(LAST_GOAL)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useGuidedRedo — when it is offered (012 FR-013, FR-014)', () => {
  it.each([
    ['a goal is showing', NEWER],
    ['the learner has said nothing', guidedState({ ...NEWER, latest_learner_message_id: null })],
  ])('while %s, only for a message of the learner', async (_name, state) => {
    if (state.latest_learner_message_id === null) mocked.messages.mockResolvedValue([HELLO])
    const { chat } = await openChat(state)

    expect(chat().isRedoOffered).toBe(
      state !== undefined && state.latest_learner_message_id !== null
    )
  })

  it('while the next goal is being made, or could not be made', async () => {
    const goal = held<guided.GuidedState>()
    mocked.goal.mockReturnValueOnce(goal.promise)
    const { chat } = await openChat(GOAL_DUE)
    expect(chat().isRedoOffered).toBe(true)

    await goal.fail(new guided.RefusedError(502, 'Unusable.'))
    expect(chat().isRedoOffered).toBe(true)
  })

  it('not while a reply is arriving, but after it failed (FR-026)', async () => {
    const line = held<api.ReplyEnd>()
    mocked.line.mockReturnValueOnce(line.promise)
    mocked.messages.mockResolvedValue([HELLO, SAID])
    const { chat } = await openChat(UNANSWERED)
    expect(chat().isRedoOffered).toBe(false)

    await line.fail(new guided.LineFailedError('Ollama is not running.'))
    expect(chat().isRedoOffered).toBe(true)
  })

  it('not while an attempt is checked or awaits a decision', async () => {
    const check = held<guided.GuidedState>()
    mocked.attempt.mockReturnValueOnce(check.promise)
    const { chat, send } = await openChat()
    await send('Sí, junto a la ventana')
    expect(chat().isRedoOffered).toBe(false)

    await check.answer({ ...REDO_MISSED, attempt: attemptOf({ state: 'missed' }) })
    expect(chat().isRedoOffered).toBe(false)
  })

  it('not while it is unknown what became of an attempt', async () => {
    mocked.attempt.mockRejectedValueOnce(LOST)
    mocked.read.mockRejectedValueOnce(LOST)
    const { chat, send } = await openChat()

    await send('Sí')

    expect(chat().isRedoOffered).toBe(false)
  })

  it('not once the chat has ended', async () => {
    const { chat } = await openChat()

    act(() => chat().stop())

    expect(chat().isRedoOffered).toBe(false)
  })
})

describe('useGuidedRedo — opening it (FR-015, FR-064; G11.4)', () => {
  it('brings back the words, the goal and its hints, and says so', async () => {
    const { chat, card, redo, announced } = await openChat()

    await redo()

    expect(chat().redo.isOpen).toBe(true)
    expect(chat().box).toMatchObject({ text: SAID.content, isFocusWanted: true })
    expect(card()).toMatchObject({ goal: ANSWERED })
    expect(announced()).toBe(`Redoing your last message. You want to say: ${TICKETS.text}`)
  })

  it('opens hints for the goal that came back', async () => {
    mocked.hints.mockResolvedValue({
      ...{ ...NEWER, answered_goal: withHints(TICKETS, 3), state_number: 7 },
    })
    const { card, openHint } = await openRedo()

    await openHint()

    expect(mocked.hints).toHaveBeenCalledWith(7, TICKETS.id, 3)
    expect(card()).toMatchObject({ goal: { id: TICKETS.id, hints_opened: 3 } })
  })

  it('a hint on its way is saved for its own goal, silently, and there after Cancel', async () => {
    const hint = held<guided.GuidedState>()
    mocked.hints.mockReturnValueOnce(hint.promise)
    const { card, openHint, redo, cancel, announced } = await openChat()
    await openHint()
    await redo()
    const said = announced()
    expect(card()).toMatchObject({ hint: { isWaiting: false, message: null } })

    await hint.answer({ ...NEWER, goal: withHints(WINDOW, 2), state_number: 7 })
    expect(card()).toMatchObject({ goal: ANSWERED, hint: { message: null } })
    expect(announced()).toBe(said)

    await cancel()
    expect(card()).toMatchObject({ goal: { id: WINDOW.id, hints_opened: 2 } })
  })

  it('a failed hint is told only on the goal that it was for', async () => {
    const hint = held<guided.GuidedState>()
    mocked.hints.mockReturnValueOnce(hint.promise)
    const { card, openHint, redo, cancel } = await openChat()
    await openHint()
    await redo()

    await hint.fail(new guided.RefusedError(502, 'Unusable.'))
    expect(card()).toMatchObject({ hint: { message: null } })

    await cancel()
    expect(card()).toMatchObject({ hint: { message: expect.stringContaining('could not') } })
  })

  it('a goal that arrives meanwhile is silent, and there after Cancel', async () => {
    const goal = held<guided.GuidedState>()
    mocked.goal.mockReturnValueOnce(goal.promise)
    const { chat, card, redo, cancel, announced } = await openChat(GOAL_DUE)
    await redo()
    act(() => chat().box.markFocused())
    const said = announced()

    await goal.answer(NEWER)
    expect(card()).toMatchObject({ goal: ANSWERED })
    expect(announced()).toBe(said)
    expect(chat().box.isFocusWanted).toBe(false)

    await cancel()
    expect(card()).toMatchObject({ goal: { id: WINDOW.id } })
  })
})

describe('useGuidedRedo — Cancel (FR-017, SC-005)', () => {
  it('before anything is sent: asks the server for nothing, and restores the box', async () => {
    const { chat, card, type, redo, cancel, lines } = await openChat()
    type('Hola,')
    await redo()
    type('something else')

    await cancel()

    expect(mocked.drop).not.toHaveBeenCalled()
    expect(chat().redo).toMatchObject({ isOpen: false, isButtonFocusWanted: true })
    expect(chat().box.text).toBe('Hola,')
    expect(card()).toMatchObject({ goal: { id: WINDOW.id, hints_opened: 1 } })
    expect(lines().map(([content]) => content)).toEqual(SAVED.map(({ content }) => content))
  })

  it('shows that the next goal is still being made, or could not be made', async () => {
    const goal = held<guided.GuidedState>()
    mocked.goal.mockReturnValueOnce(goal.promise)
    const chat = await openRedo(GOAL_DUE)
    await chat.cancel()
    expect(chat.card()).toMatchObject({ kind: 'waiting' })

    await chat.redo()
    await goal.fail(new guided.RefusedError(502, 'Unusable.'))
    await chat.cancel()

    expect(chat.card()).toMatchObject({ kind: 'failed', retry: 'goal' })
    expect(mocked.goal).toHaveBeenCalledOnce()
  })

  it('shows the Retry of a failed reply, also after an attempt', async () => {
    mocked.line.mockRejectedValueOnce(new guided.LineFailedError('Ollama is not running.'))
    mocked.messages.mockResolvedValue([HELLO, SAID])
    const missed = { ...REDO_MISSED, goal: null, last_message_id: 2 }
    mocked.attempt.mockResolvedValueOnce(missed)
    mocked.drop.mockResolvedValue({ ...UNANSWERED, state_number: 9 })
    const chat = await openRedo(UNANSWERED)
    await chat.send(FIXED)

    await chat.cancel()

    expect(chat.card()).toMatchObject({ kind: 'failed', retry: 'reply' })
    expect(mocked.line).toHaveBeenCalledOnce()
  })

  it('during a check: takes the attempt back, with Send off until that is answered', async () => {
    const check = held<guided.GuidedState>()
    const drop = held<guided.GuidedState>()
    mocked.attempt.mockReturnValueOnce(check.promise)
    mocked.drop.mockReturnValueOnce(drop.promise)
    const chat = await openRedo()
    await chat.send(FIXED)
    expect(mocked.attempt.mock.lastCall![1]).toMatchObject({ replaces_message_id: 2 })
    expect(chat.chat().redo.isOpen).toBe(true)

    await chat.cancel()
    expect(mocked.drop).toHaveBeenCalledWith(7, 'a1')
    expect(chat.screen()).toMatchObject({ attempt: null, isBoxOn: true, canSend: false })
    expect(chat.card()).toMatchObject({ goal: { id: WINDOW.id } })

    await drop.answer(CANCELLED)
    expect(chat.screen()).toMatchObject({ canSend: true })
    expect(mocked.messages).toHaveBeenCalledOnce()
  })

  it.each([
    ['a miss', (check: ReturnType<typeof held<guided.GuidedState>>) => check.answer(REDO_MISSED)],
    [
      'a refusal',
      (check: ReturnType<typeof held<guided.GuidedState>>) =>
        check.fail(new guided.RefusedError(409, 'The chat has changed. Check it and send again.')),
    ],
    ['a lost connection', (check: ReturnType<typeof held<guided.GuidedState>>) => check.fail(LOST)],
  ])('a late answer for the cancelled attempt changes nothing: %s', async (_name, arrive) => {
    const check = held<guided.GuidedState>()
    mocked.attempt.mockReturnValueOnce(check.promise)
    const chat = await openChat()
    chat.type('Sí,')
    await chat.redo()
    await chat.send(FIXED)
    await chat.cancel()

    await arrive(check)

    expect(chat.chat().box.text).toBe('Sí,')
    expect(chat.chat().error).toBeNull()
    expect(chat.screen()).toMatchObject({ attempt: null, canSend: true })
    expect(mocked.read).not.toHaveBeenCalled()
  })

  it('too late: shows the new version, and drops the text that was set aside', async () => {
    const check = held<guided.GuidedState>()
    mocked.attempt.mockReturnValueOnce(check.promise)
    mocked.drop.mockResolvedValue({ ...REDONE_BEFORE, state_number: 9 })
    const chat = await openChat()
    chat.type('Sí,')
    await chat.redo()
    await chat.send(FIXED)
    mocked.messages.mockResolvedValue(REPLACED)

    await chat.cancel()

    expect(chat.lines().map(([content]) => content)).toEqual([HELLO.content, FIXED, 'Muy bien.'])
    expect(chat.chat().box.text).toBe('')
    expect(chat.card()).toMatchObject({ goal: { id: 9 } })
  })

  it('after a lost connection: takes the attempt back once more if it is still there', async () => {
    mocked.attempt.mockResolvedValueOnce(REDO_MISSED)
    mocked.drop.mockRejectedValueOnce(LOST)
    mocked.read.mockResolvedValue(REDO_CHECKING)
    const chat = await openRedo()
    await chat.send(FIXED)

    await chat.cancel()

    expect(mocked.drop).toHaveBeenCalledTimes(2)
    expect(chat.screen()).toMatchObject({ attempt: null, canSend: true })
  })

  it('when nothing can be read: keeps Send off, and Retry takes the attempt back', async () => {
    mocked.attempt.mockResolvedValueOnce(REDO_MISSED)
    mocked.drop.mockRejectedValueOnce(LOST)
    mocked.read.mockRejectedValueOnce(LOST)
    const chat = await openRedo()
    await chat.send(FIXED)
    await chat.cancel()
    expect(chat.card()).toMatchObject({ goal: { id: WINDOW.id }, notice: { retry: 'state' } })
    expect(chat.screen().canSend).toBe(false)

    mocked.read.mockResolvedValue(REDO_MISSED)
    await chat.retry('state')

    expect(mocked.drop).toHaveBeenCalledTimes(2)
    expect(chat.screen()).toMatchObject({ attempt: null, canSend: true })
  })

  it('while it is unknown whether the attempt arrived: takes it back all the same', async () => {
    mocked.attempt.mockRejectedValueOnce(LOST)
    mocked.read.mockRejectedValueOnce(LOST)
    const chat = await openRedo()
    await chat.send(FIXED)
    expect(chat.card()).toMatchObject({ goal: ANSWERED, notice: { retry: 'state' } })

    await chat.cancel()

    expect(mocked.drop).toHaveBeenCalledWith(7, 'a1')
    expect(chat.card()).toMatchObject({ goal: { id: WINDOW.id }, notice: null })
    expect(chat.screen().canSend).toBe(true)
    expect(chat.chat().box.text).toBe('')
  })
})

describe('useGuidedRedo — Cancel after several attempts (FR-017, FR-065, SC-005; review of 7B)', () => {
  const NOT_SENT = 'Your message was not sent. It is still in the message box.'
  const SECOND = `${FIXED} a Sevilla`
  const STILL_MISSED = { ...REDO_MISSED, state_number: 9, round: 2 }
  const ALL_GONE = { ...CANCELLED, state_number: 10, round: 3 }

  /** The first version, `a1`, was missed. The second, `a2`, is what `answer` says. */
  const sendTwo = async (answer: () => Promise<guided.GuidedState>) => {
    mocked.attempt.mockResolvedValueOnce(REDO_MISSED).mockImplementationOnce(answer)
    const chat = await openRedo()
    await chat.send(FIXED)
    await chat.send(SECOND)
    return chat
  }
  /** The kept exchange, the newer goal, and nothing that could still replace them. */
  const expectAllKept = ({ screen, card, lines }: Awaited<ReturnType<typeof openChat>>) => {
    expect(screen()).toMatchObject({ attempt: null, canSend: true, isRedoing: false })
    expect(card()).toMatchObject({ goal: { id: WINDOW.id }, decision: null, notice: null })
    expect(lines().map(([content]) => content)).toEqual(SAVED.map(({ content }) => content))
  }
  const droppedIds = () => mocked.drop.mock.calls.map(([, attemptId]) => attemptId)

  it('the only one is reported as not sent: takes it back, as it may still arrive', async () => {
    mocked.attempt.mockRejectedValueOnce(LOST)
    mocked.read.mockResolvedValue(NEWER)
    const chat = await openRedo()
    await chat.send(FIXED)
    expect(chat.chat().error).toBe(NOT_SENT)

    await chat.cancel()

    expect(droppedIds()).toEqual(['a1'])
    expectAllKept(chat)
  })

  it('two are reported as not sent, and the first arrives after all: takes back both', async () => {
    mocked.attempt.mockRejectedValueOnce(LOST).mockRejectedValueOnce(LOST)
    mocked.read.mockResolvedValue(NEWER)
    mocked.drop.mockResolvedValueOnce(STILL_MISSED).mockResolvedValueOnce(ALL_GONE)
    const chat = await openRedo()
    await chat.send(FIXED)
    await chat.send(SECOND)

    await chat.cancel()

    expect(droppedIds()).toEqual(['a2', 'a1'])
    expectAllKept(chat)
  })

  it('a version of an earlier redo is not taken back again', async () => {
    mocked.attempt.mockRejectedValueOnce(LOST)
    mocked.read.mockResolvedValue(NEWER)
    const chat = await openRedo()
    await chat.send(FIXED)
    await chat.cancel()
    await chat.redo()

    await chat.cancel()

    expect(droppedIds()).toEqual(['a1'])
  })

  it('the second never arrived: takes back the first', async () => {
    mocked.read.mockResolvedValue(REDO_MISSED)
    mocked.drop.mockResolvedValueOnce(STILL_MISSED).mockResolvedValueOnce(ALL_GONE)
    const chat = await sendTwo(() => Promise.reject(LOST))
    expect(chat.chat().error).toBe(NOT_SENT)

    await chat.cancel()

    expect(droppedIds()).toEqual(['a2', 'a1'])
    expectAllKept(chat)
  })

  it('the second is on its way: takes back the first too, which is still there', async () => {
    const check = held<guided.GuidedState>()
    mocked.drop.mockResolvedValueOnce(STILL_MISSED).mockResolvedValueOnce(ALL_GONE)
    const chat = await sendTwo(() => check.promise)

    await chat.cancel()
    expect(droppedIds()).toEqual(['a2', 'a1'])
    expectAllKept(chat)

    await check.fail(new guided.RefusedError(409, 'The chat has changed. Check it and send again.'))
    expectAllKept(chat)
  })

  it('the second is unknown, and Retry finds the first: takes that back', async () => {
    mocked.read.mockRejectedValueOnce(LOST).mockResolvedValue(REDO_MISSED)
    mocked.drop.mockResolvedValueOnce(STILL_MISSED).mockResolvedValueOnce(ALL_GONE)
    const chat = await sendTwo(() => Promise.reject(LOST))
    expect(chat.card()).toMatchObject({ notice: { retry: 'state' } })
    await chat.retry('state')
    expect(chat.chat().box.text).toBe(SECOND)

    await chat.cancel()

    expect(droppedIds()).toEqual(['a2', 'a1'])
    expectAllKept(chat)
  })

  it('the second is unknown: takes back both without a Retry', async () => {
    mocked.read.mockRejectedValueOnce(LOST)
    mocked.drop.mockResolvedValueOnce(STILL_MISSED).mockResolvedValueOnce(ALL_GONE)
    const chat = await sendTwo(() => Promise.reject(LOST))

    await chat.cancel()

    expect(droppedIds()).toEqual(['a2', 'a1'])
    expectAllKept(chat)
  })

  it('nobody knows whether the first is gone: Send stays off, and Retry takes it back', async () => {
    mocked.drop.mockResolvedValueOnce(STILL_MISSED).mockRejectedValueOnce(LOST)
    mocked.read.mockRejectedValueOnce(LOST).mockResolvedValue(STILL_MISSED)
    const chat = await sendTwo(() => held<guided.GuidedState>().promise)

    await chat.cancel()
    expect(chat.screen()).toMatchObject({ attempt: null, canSend: false })
    expect(chat.card()).toMatchObject({ goal: { id: WINDOW.id }, notice: { retry: 'state' } })

    mocked.drop.mockResolvedValue(ALL_GONE)
    await chat.retry('state')
    expect(droppedIds()).toEqual(['a2', 'a1', 'a1'])
    expectAllKept(chat)
  })

  it('a server that keeps failing is not asked for ever', async () => {
    mocked.read.mockResolvedValue(REDO_MISSED)
    mocked.drop.mockRejectedValue(LOST)
    const chat = await sendTwo(() => held<guided.GuidedState>().promise)

    await chat.cancel()

    expect(droppedIds()).toHaveLength(4)
    expect(chat.card()).toMatchObject({ notice: { retry: 'state' } })
  })

  it('Try again after a second that never arrived leaves no attempt either', async () => {
    mocked.read.mockResolvedValue(REDO_MISSED)
    const chat = await sendTwo(() => Promise.reject(LOST))

    await act(async () => chat.chat().tryAgain())

    expect(droppedIds()).toEqual(['a1'])
    expect(chat.screen()).toMatchObject({ attempt: null, canSend: true, isRedoing: true })
    await chat.cancel()
    expectAllKept(chat)
  })
})

describe('useGuidedRedo — Cancel is not sure that the server heard it (FR-017, SC-005)', () => {
  const timesDropped = () => mocked.drop.mock.calls.length
  /** The version was reported as not sent, and may still be on its way. */
  const cancelLost = async () => {
    mocked.attempt.mockRejectedValueOnce(LOST)
    const chat = await openRedo()
    await chat.send(FIXED)
    await chat.cancel()
    return chat
  }

  it('a read without the attempt is not enough: takes it back again', async () => {
    mocked.read.mockResolvedValue(NEWER)
    mocked.drop.mockRejectedValueOnce(LOST)

    const chat = await cancelLost()

    expect(timesDropped()).toBe(2)
    expect(chat.screen()).toMatchObject({ canSend: true })
    expect(chat.card()).toMatchObject({ goal: { id: WINDOW.id }, notice: null })
  })

  it.each([
    ['a newer round, in which it would be refused', CANCELLED],
    ['the end of the chat', { ...NEWER, next_step: 'none' as const, state_number: 9 }],
  ])('a read that tells of %s is enough', async (_name, state) => {
    mocked.read.mockResolvedValueOnce(NEWER).mockResolvedValue(state)
    mocked.drop.mockRejectedValueOnce(LOST)

    const chat = await cancelLost()

    expect(timesDropped()).toBe(1)
    expect(chat.card()).not.toMatchObject({ notice: { retry: 'state' } })
  })

  it('no request arrives: Send stays off, and Retry takes it back', async () => {
    mocked.read.mockResolvedValue(NEWER)
    mocked.drop.mockRejectedValue(LOST)
    const chat = await cancelLost()
    const before = timesDropped()
    expect(before).toBe(4)
    expect(chat.screen()).toMatchObject({ canSend: false })
    expect(chat.card()).toMatchObject({ notice: { retry: 'state' } })

    mocked.drop.mockResolvedValue(CANCELLED)
    await chat.retry('state')

    expect(mocked.drop.mock.calls.slice(before)).toEqual([[7, 'a1']])
    expect(chat.screen()).toMatchObject({ canSend: true })
    expect(chat.card()).toMatchObject({ goal: { id: WINDOW.id }, notice: null })
  })

  it('a version that joined all the same: the chat goes on', async () => {
    const check = held<guided.GuidedState>()
    mocked.attempt.mockReturnValueOnce(check.promise)
    const chat = await openRedo()
    await chat.send(FIXED)
    await chat.cancel()

    await check.answer({ ...REDONE, state_number: 11, round: 2 })

    expect(chat.lines().map(([content]) => content)).toContain('Muy bien.')
    expect(chat.card()).toMatchObject({ goal: { id: 9 } })
  })
})

describe('useGuidedRedo — the exchange goes while a redo is open (review of 7B)', () => {
  const GONE = { ...REDONE_BEFORE, state_number: 9, round: 2 }
  const expectNewVersion = (chat: Awaited<ReturnType<typeof openChat>>) => {
    expect(chat.chat().redo.isOpen).toBe(false)
    expect(chat.chat().box.text).toBe('')
    expect(chat.lines().map(([content]) => content)).toEqual([HELLO.content, FIXED, 'Muy bien.'])
  }

  it('Redo pressed again before Cancel is answered, and the version had joined', async () => {
    const drop = held<guided.GuidedState>()
    mocked.attempt.mockReturnValueOnce(held<guided.GuidedState>().promise)
    mocked.drop.mockReturnValueOnce(drop.promise)
    const chat = await openChat()
    chat.type('Sí,')
    await chat.redo()
    await chat.send(FIXED)
    await chat.cancel()
    await chat.redo()
    expect(chat.chat().box.text).toBe(SAID.content)
    mocked.messages.mockResolvedValue(REPLACED)

    await drop.answer(GONE)

    expectNewVersion(chat)
  })

  it('another tab replaces it while nothing was sent here', async () => {
    const hint = held<guided.GuidedState>()
    mocked.hints.mockReturnValueOnce(hint.promise)
    const chat = await openRedo()
    await chat.openHint()
    mocked.messages.mockResolvedValue(REPLACED)

    await hint.answer(GONE)

    expectNewVersion(chat)
  })

  it('another tab replaces it: text that was changed here stays', async () => {
    const hint = held<guided.GuidedState>()
    mocked.hints.mockReturnValueOnce(hint.promise)
    const chat = await openRedo()
    await chat.openHint()
    chat.type(`${SAID.content} para mañana`)
    mocked.messages.mockResolvedValue(REPLACED)

    await hint.answer(GONE)

    expect(chat.chat().redo.isOpen).toBe(false)
    expect(chat.chat().box.text).toBe(`${SAID.content} para mañana`)
  })

  it('another tab replaces it: the old words go, and a recording goes on', async () => {
    const hint = held<guided.GuidedState>()
    mocked.hints.mockReturnValueOnce(hint.promise)
    const chat = await openRedo()
    await chat.openHint()
    await act(async () => chat.chat().box.startRecording())
    recorder.cancelRecording.mockClear()
    mocked.messages.mockResolvedValue(REPLACED)

    await hint.answer(GONE)

    expect(chat.chat().box.text).toBe('')
    expect(recorder.cancelRecording).not.toHaveBeenCalled()
  })

  it('text for the newer goal stays when no redo is open any more', async () => {
    const hint = held<guided.GuidedState>()
    mocked.hints.mockReturnValueOnce(hint.promise)
    const chat = await openRedo()
    await chat.cancel()
    chat.type('Sí, junto a la ventana')
    await chat.openHint()
    mocked.messages.mockResolvedValue(REPLACED)

    await hint.answer(GONE)

    expect(chat.chat().box.text).toBe('Sí, junto a la ventana')
  })

  it('a version that was refused because of that stays in the box, with the reason', async () => {
    mocked.attempt.mockRejectedValueOnce(new guided.RefusedError(409, 'The chat has changed.'))
    mocked.read.mockResolvedValue(GONE)
    const chat = await openRedo()
    mocked.messages.mockResolvedValue(REPLACED)

    await chat.send(FIXED)

    expect(chat.chat().redo.isOpen).toBe(false)
    expect(chat.chat()).toMatchObject({ box: { text: FIXED }, error: 'The chat has changed.' })
  })
})

describe('useGuidedRedo — an attempt of another tab (review of 7B)', () => {
  it.each([
    ['checked', REDO_CHECKING],
    ['missed', REDO_MISSED],
  ])('a redo that is %s there is no answer to the newer goal here', async (_name, state) => {
    mocked.hints.mockResolvedValue(state)
    const chat = await openChat()

    await chat.openHint()

    expect(chat.screen()).toMatchObject({ attempt: null, isBoxOn: true, canSend: true })
    expect(chat.card()).toMatchObject({ goal: { id: WINDOW.id }, decision: null })
    await chat.send('Sí')
    expect(mocked.attempt.mock.lastCall![1].replaces_message_id).toBeUndefined()
  })

  it('while the goal is still due here, it is asked for', async () => {
    mocked.goal.mockResolvedValueOnce({ ...REDO_MISSED, goal: null }).mockResolvedValueOnce(NEWER)
    const chat = await openChat(GOAL_DUE)

    expect(mocked.goal).toHaveBeenCalledTimes(2)
    expect(chat.screen().attempt).toBeNull()
  })

  it('an answer to the newer goal is no new version here', async () => {
    const missed = attemptOf({ attempt_id: 'other', content: 'Sí', state: 'missed' })
    mocked.hints.mockResolvedValue({ ...REDO_MISSED, attempt: missed })
    const chat = await openRedo()

    await chat.openHint()
    expect(chat.screen().attempt).toBeNull()
    expect(chat.card()).toMatchObject({ goal: { id: TICKETS.id }, decision: null })

    await chat.cancel()
    expect(mocked.drop).not.toHaveBeenCalled()
    expect(chat.card()).toMatchObject({ goal: { id: WINDOW.id }, decision: { attemptId: 'other' } })
  })
})

describe('useGuidedRedo — the new version (FR-019, FR-025, FR-028, FR-065)', () => {
  it('takes the place of the old exchange, and a new goal follows', async () => {
    const line = held<api.ReplyEnd>()
    mocked.line.mockReturnValueOnce(line.promise)
    const chat = await openRedo()
    act(() => chat.chat().audio.replay(3))
    await act(() => vi.advanceTimersByTimeAsync(1))

    await chat.send(FIXED)

    expect(chat.lines()).toEqual([
      [HELLO.content, 'sent'],
      [SAID.content, 'leaving'],
      [REPLY.content, 'leaving'],
      [FIXED, 'sent'],
    ])
    expect(chat.chat().audio.source).toBeNull()
    expect(chat.chat().redo.isOpen).toBe(false)
    expect(chat.chat().summaryRevision).toBeNull()

    await line.answer({ message_id: 5 })
    expect(chat.chat().summaryRevision).toBe(4)
    expect(chat.card()).toMatchObject({ goal: { id: 9 } })
    expect(chat.chat().isRedoOffered).toBe(true)
  })

  it('stays open after a miss; Continue then replaces the exchange', async () => {
    mocked.attempt.mockResolvedValueOnce(REDO_MISSED)
    mocked.goOn.mockResolvedValue({ ...REDONE, outcomes: { 4: 'continued' }, state_number: 10 })
    const chat = await openRedo()
    await chat.send(FIXED)
    expect(chat.chat().redo.isOpen).toBe(true)
    expect(chat.card()).toMatchObject({ goal: ANSWERED, decision: { feedback: NEARLY } })

    await act(async () => chat.chat().continueAsSaid())

    expect(chat.chat().redo.isOpen).toBe(false)
    expect(chat.lines().filter(([, status]) => status === 'sent')).toHaveLength(3)
  })

  it('Try again keeps the redo, and the next attempt is a redo too', async () => {
    mocked.attempt.mockResolvedValueOnce(REDO_MISSED)
    const chat = await openRedo()
    await chat.send(FIXED)

    await act(async () => chat.chat().tryAgain())
    expect(chat.chat().redo.isOpen).toBe(true)
    expect(chat.card()).toMatchObject({ goal: ANSWERED, decision: null })
    expect(chat.chat().box.text).toBe(FIXED)

    await chat.send(`${FIXED} a Sevilla`)
    expect(mocked.attempt.mock.lastCall![1]).toMatchObject({ replaces_message_id: 2, round: 2 })
  })

  it.each([
    ['refused', new guided.RefusedError(409, 'The chat has changed. Check it and send again.')],
    ['lost', LOST],
  ])('a version that is %s keeps the exchange, the text and the redo', async (_name, error) => {
    mocked.attempt.mockRejectedValueOnce(error)
    mocked.read.mockResolvedValue({ ...NEWER, round: 2 })
    const chat = await openRedo()

    await chat.send(FIXED)

    expect(chat.chat().redo.isOpen).toBe(true)
    expect(chat.chat().box.text).toBe(FIXED)
    expect(chat.chat().error).not.toBeNull()
    expect(chat.lines()).toHaveLength(3)
  })

  it('shows the new version when only a read tells that it joined', async () => {
    mocked.attempt.mockRejectedValueOnce(LOST)
    mocked.read.mockResolvedValue(REDONE_BEFORE)
    const chat = await openRedo()
    mocked.messages.mockResolvedValue(REPLACED)

    await chat.send(FIXED)

    expect(chat.chat().redo.isOpen).toBe(false)
    expect(chat.lines().map(([content]) => content)).toEqual([HELLO.content, FIXED, 'Muy bien.'])
    expect(chat.chat().summaryRevision).toBe(4)
  })

  it('a goal request for the old line asks for no reply of its own', async () => {
    const goal = held<guided.GuidedState>()
    mocked.goal.mockReturnValueOnce(goal.promise)
    const line = held<api.ReplyEnd>()
    mocked.line.mockReturnValueOnce(line.promise)
    const chat = await openRedo(GOAL_DUE)
    await chat.send(FIXED)

    await goal.answer({ ...REDONE_BEFORE, state_number: 9 })
    expect(mocked.line).toHaveBeenCalledOnce()

    await line.answer({ message_id: 5 })
    expect(mocked.goal).toHaveBeenCalledTimes(2)
    expect(chat.card()).toMatchObject({ goal: { id: 9 } })
  })

  it('a goal request for the old line that fails late says nothing about the new one', async () => {
    const goal = held<guided.GuidedState>()
    mocked.goal.mockReturnValueOnce(goal.promise)
    const next = held<guided.GuidedState>()
    const chat = await openRedo(GOAL_DUE)
    mocked.goal.mockReturnValueOnce(next.promise)
    await chat.send(FIXED)
    expect(chat.card()).toMatchObject({ kind: 'waiting' })

    await goal.fail(new guided.RefusedError(502, 'Unusable.'))

    expect(chat.card()).toMatchObject({ kind: 'waiting' })
    await next.answer(LAST_GOAL)
    expect(chat.card()).toMatchObject({ goal: { id: 9 } })
  })

  it('a goal request that ends during the check does not look for its result as well', async () => {
    const goal = held<guided.GuidedState>()
    mocked.goal.mockReturnValueOnce(goal.promise)
    mocked.attempt.mockReturnValueOnce(held<guided.GuidedState>().promise)
    const chat = await openRedo(GOAL_DUE)
    await chat.send(FIXED)

    await goal.answer(REDO_CHECKING)
    await oneSecond()

    expect(mocked.read).not.toHaveBeenCalled()
  })

  it('End Chat during a redo leaves the old exchange as it was (FR-066)', async () => {
    const chat = await openRedo()

    act(() => chat.chat().stop())

    expect(chat.chat().redo.isOpen).toBe(false)
    expect(chat.lines()).toHaveLength(3)
  })
})

describe('useGuidedRedo — something else (FR-043, FR-064)', () => {
  it('goes on silently while a redo is open, and shows after Cancel', async () => {
    const swap = held<guided.GuidedState>()
    vi.mocked(guided.swapGoal).mockReturnValueOnce(swap.promise)
    const chat = await openChat()
    await act(async () => chat.chat().findSomethingElse())
    await chat.redo()
    const said = chat.announced()
    expect(chat.card()).toMatchObject({ goal: ANSWERED, swap: null })

    await swap.answer({ ...NEWER, goal: { ...WINDOW, id: 8 }, state_number: 7 })
    expect(chat.card()).toMatchObject({ goal: ANSWERED })
    expect(chat.announced()).toBe(said)

    await chat.cancel()
    expect(chat.card()).toMatchObject({ goal: { id: 8 } })
  })

  it('a version sent after a swap that is not known here is refused, and the redo stays', async () => {
    const refusal = 'The chat has changed. Check it and send again.'
    const swapped = { ...NEWER, goal: { ...WINDOW, id: 8 }, state_number: 7, round: 2 }
    vi.mocked(guided.swapGoal).mockReturnValueOnce(held<guided.GuidedState>().promise)
    mocked.attempt.mockRejectedValueOnce(new guided.RefusedError(409, refusal))
    mocked.read.mockResolvedValue(swapped)
    const chat = await openChat()
    await act(async () => chat.chat().findSomethingElse())
    await chat.redo()

    await chat.send(FIXED)

    expect(chat.chat()).toMatchObject({ redo: { isOpen: true }, box: { text: FIXED } })
    expect(chat.chat().error).toBe(refusal)
    expect(chat.card()).toMatchObject({ goal: ANSWERED, decision: null })
    await act(async () => chat.chat().box.submit())
    expect(mocked.attempt.mock.lastCall![1]).toMatchObject({ round: 2, replaces_message_id: 2 })
  })

  it('is dropped by the new version', async () => {
    vi.mocked(guided.swapGoal).mockReturnValueOnce(held<guided.GuidedState>().promise)
    mocked.attempt.mockResolvedValueOnce(REDO_MISSED)
    const chat = await openChat()
    await act(async () => chat.chat().findSomethingElse())
    await chat.redo()
    await chat.send(FIXED)

    await chat.cancel()

    expect(chat.card()).toMatchObject({ goal: { id: WINDOW.id }, swap: { isWaiting: false } })
  })
})
