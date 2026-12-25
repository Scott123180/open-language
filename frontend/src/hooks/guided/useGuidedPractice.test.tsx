import { act, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../services/api'
import * as guided from '../../services/guidedApi'
import { ENDED_SCREEN } from '../../services/guidedScreen'
import {
  ANSWERING,
  CHECK_FAILED,
  CHECKING,
  FAILED_CHECK,
  guidedState,
  JOINED,
  JOINED_BEFORE,
  MISSED,
  NATIVE,
  NEARLY,
  TICKETS,
  WINDOW,
  withHints,
} from './guidedStates.test.utils'
import { useGuidedPractice } from './useGuidedPractice'

vi.mock('../../services/api')
vi.mock('../../services/guidedApi', async (original) => {
  const actual = await original<typeof guided>()
  return {
    ...actual,
    /** The id that the states of guidedStates.test.utils have. */
    attemptFrom: (...sent: Parameters<typeof guided.attemptFrom>) => ({
      ...actual.attemptFrom(...sent),
      attempt_id: 'a1',
    }),
    resumeGuided: vi.fn(),
    readGuided: vi.fn(),
    prepareGoal: vi.fn(),
    sendAttempt: vi.fn(),
    streamPartnerLine: vi.fn(),
    openHints: vi.fn(),
    checkAgain: vi.fn(),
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

const CONVERSATION: api.Conversation = {
  id: 7,
  scenario_id: 'buy-train-ticket',
  scenario_title: 'Buy a Train Ticket',
  target_language: 'es',
  native_language: 'en',
  target_language_name: 'Spanish',
  native_language_name: 'English',
  status: 'active',
  started_at: '2026-12-24T00:00:00Z',
  ended_at: null,
  llm_model: 'llama3.1',
  custom_prompt: null,
  is_guided: true,
}

const messageOf = (id: number, role: api.Message['role'], content: string): api.Message => ({
  ...{ id, role, content, conversation_id: 7 },
  ...{ input_source: null, created_at: '2026-12-24T00:00:00Z', tts_audio_path: null },
})
const HELLO = messageOf(1, 'assistant', '¡Buenos días!')
const SAID = messageOf(2, 'user', 'Quiero dos billetes')
const REPLY = messageOf(3, 'assistant', 'Muy bien.')

const NEXT_GOAL = guidedState({
  next_step: 'answer',
  goal: WINDOW,
  answered_goal: TICKETS,
  outcomes: { 2: 'met' },
  latest_learner_message_id: 2,
  last_message_id: 3,
  state_number: 6,
})
const GOAL_DUE = { ...NEXT_GOAL, next_step: 'goal' as const, goal: null, state_number: 4 }

const HINT = { label: 'Hint', isWaiting: false, isOff: false, message: null }
const LOST = new TypeError('Failed to fetch')
const GOAL_FAILED = 'Your next goal could not be loaded. The conversation is saved.'
const NOT_SENT = 'Your message was not sent. It is still in the message box.'
const UNKNOWN = 'The connection was lost. Your words are still in the message box.'

const mocked = {
  resume: vi.mocked(guided.resumeGuided),
  read: vi.mocked(guided.readGuided),
  goal: vi.mocked(guided.prepareGoal),
  attempt: vi.mocked(guided.sendAttempt),
  line: vi.mocked(guided.streamPartnerLine),
  hints: vi.mocked(guided.openHints),
  checkAgain: vi.mocked(guided.checkAgain),
  goOn: vi.mocked(guided.continueAsSaid),
  drop: vi.mocked(guided.dropAttempt),
  swap: vi.mocked(guided.swapGoal),
  messages: vi.mocked(api.getMessages),
}

const setReview = (isOn: boolean) =>
  vi
    .mocked(api.getSettings)
    .mockResolvedValue({ review_before_sending: isOn } as unknown as api.AppSettings)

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

/** Lets a test speak for the partner. */
const holdLine = () => {
  const end = held<api.ReplyEnd>()
  let onToken: (token: string) => void = () => {}
  mocked.line.mockImplementationOnce(async (_id, _line, hear) => {
    onToken = hear
    return end.promise
  })
  return { ...end, say: (token: string) => act(() => onToken(token)) }
}

const settled = () => act(async () => {})

const openChat = async (wrapper?: typeof StrictMode) => {
  const { result, unmount } = renderHook(() => useGuidedPractice(CONVERSATION), { wrapper })
  await settled()
  const chat = () => result.current
  return {
    ...{ chat, unmount },
    lines: () => chat().transcript.entries.map(({ content }) => content),
    card: () => chat().screen.card,
    type: (text: string) => act(() => chat().box.setText(text)),
    submit: () => act(async () => chat().box.submit()),
    openHint: () => act(async () => chat().openHint()),
    swap: () => act(async () => chat().findSomethingElse()),
    tryAgain: () => act(async () => chat().tryAgain()),
    checkAgain: () => act(async () => chat().checkAgain()),
    goOn: () => act(async () => chat().continueAsSaid()),
    decision: () => {
      const { card } = chat().screen
      return card?.kind === 'goal' ? card.decision : undefined
    },
    announced: () => chat().announcer.announcement?.text,
    retry: () =>
      act(async () => {
        const { card } = chat().screen
        const notice = card?.kind === 'goal' ? card.notice : card
        if (notice && 'retry' in notice) chat().retry(notice.retry)
      }),
    speak: async (text: string) => {
      vi.mocked(api.transcribeAudio).mockResolvedValueOnce({
        ...{ text, detected_language: 'es', confidence: 0.9, is_low_confidence: false },
      })
      await act(() => chat().box.stopRecording())
    },
  }
}

const say = async (chat: Awaited<ReturnType<typeof openChat>>, text = 'Quiero dos billetes') => {
  chat.type(text)
  await chat.submit()
}

const oneSecond = (times = 1) => act(() => vi.advanceTimersByTimeAsync(1000 * times))

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  recorder.stopRecording.mockResolvedValue(new Blob(['audio']))
  setReview(true)
  vi.mocked(api.getPracticeLanguages).mockResolvedValue([])
  mocked.resume.mockResolvedValue(ANSWERING)
  mocked.messages.mockResolvedValue([HELLO])
  mocked.attempt.mockResolvedValue(JOINED)
  mocked.line.mockImplementation(async (_id, line, hear) => {
    hear(line === 'open' ? '¡Buenos días!' : 'Muy bien.')
    return { message_id: line === 'open' ? 1 : 3 }
  })
  mocked.goal.mockResolvedValue(NEXT_GOAL)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useGuidedPractice — opening the page', () => {
  it('opens a new chat, and brings the first goal once the partner has spoken', async () => {
    mocked.resume.mockResolvedValue(guidedState())
    mocked.messages.mockResolvedValue([])
    mocked.goal.mockResolvedValue(ANSWERING)
    const line = holdLine()
    const { chat, card, lines } = await openChat()
    expect(card()).toEqual({ kind: 'waiting', text: 'Starting the conversation…' })

    line.say('¡Buenos ')
    line.say('días!')
    expect(card()).toBeNull()
    await line.answer({ message_id: 1 })

    expect(mocked.line).toHaveBeenCalledWith(7, 'open', expect.any(Function))
    expect(lines()).toEqual(['¡Buenos días!'])
    expect(chat().audio.source).toBe('/api/audio/tts/1')
    expect(card()).toMatchObject({ kind: 'goal', goal: TICKETS })
  })

  it('follows the saved conversation when the opening came too late', async () => {
    mocked.resume.mockResolvedValue(guidedState())
    const line = holdLine()
    const { chat, card, lines } = await openChat()
    line.say('¡Hola')
    mocked.read.mockResolvedValue(ANSWERING)
    mocked.messages.mockResolvedValue([HELLO])

    await line.answer({ message_id: null, is_superseded: true })

    expect(lines()).toEqual(['¡Buenos días!'])
    expect(card()).toMatchObject({ kind: 'goal', goal: TICKETS })
    expect(chat().audio.source).toBeNull()
  })

  it('reads the state when the opening is refused because the chat has ended', async () => {
    mocked.resume.mockResolvedValue(guidedState())
    mocked.messages.mockResolvedValue([])
    mocked.line.mockRejectedValueOnce(new guided.RefusedError(409, 'This chat has ended.'))
    mocked.read.mockResolvedValue(guidedState({ next_step: 'none', state_number: 9 }))

    const { chat, card } = await openChat()

    expect(card()).toBeNull()
    expect(chat().screen.isBoxOn).toBe(false)
    expect(mocked.line).toHaveBeenCalledOnce()
  })

  it('shows a reopened chat as it was, and asks for nothing', async () => {
    const { card, lines } = await openChat()

    expect(lines()).toEqual(['¡Buenos días!'])
    expect(card()).toMatchObject({ kind: 'goal', goal: TICKETS })
    expect(mocked.line).not.toHaveBeenCalled()
    expect(mocked.goal).not.toHaveBeenCalled()
  })

  it('loads the transcript after the resume, which may have dropped a redo', async () => {
    await openChat()

    const [resumed] = mocked.resume.mock.invocationCallOrder
    expect(mocked.messages.mock.invocationCallOrder[0]).toBeGreaterThan(resumed)
  })

  it('asks for a goal that is still missing', async () => {
    mocked.resume.mockResolvedValue(GOAL_DUE)
    mocked.messages.mockResolvedValue([HELLO, SAID, REPLY])

    const { card } = await openChat()

    expect(card()).toMatchObject({ goal: WINDOW })
  })

  it('waits with an empty bubble for a reply that is still missing', async () => {
    mocked.resume.mockResolvedValue(JOINED_BEFORE)
    mocked.messages.mockResolvedValue([HELLO, SAID])
    holdLine()

    const { card, lines } = await openChat()

    expect(card()).toBeNull()
    expect(lines()).toEqual(['¡Buenos días!', 'Quiero dos billetes', ''])
  })

  it('resumes once in strict mode, and still answers', async () => {
    const { card } = await openChat(StrictMode)

    expect(mocked.resume).toHaveBeenCalledOnce()
    expect(card()).toMatchObject({ goal: TICKETS })
  })

  it('offers Retry when the chat cannot be loaded', async () => {
    mocked.resume.mockRejectedValueOnce(LOST)
    const { card, retry } = await openChat()
    expect(card()).toEqual({ kind: 'failed', message: 'The connection was lost.', retry: 'resume' })

    await retry()

    expect(card()).toMatchObject({ goal: TICKETS })
  })

  it('gets the session ready when it is the learner who speaks next', async () => {
    await openChat()

    expect(api.warmSession).toHaveBeenCalledWith(7)
  })
})

describe('useGuidedPractice — a goal that is met (FR-055)', () => {
  it('moves on to the reply and the next goal without a press', async () => {
    const line = holdLine()
    const next = held<guided.GuidedState>()
    mocked.goal.mockReturnValueOnce(next.promise)
    const chat = await openChat()

    await say(chat)
    expect(chat.card()).toMatchObject({ goal: TICKETS, isMet: true })
    expect(chat.lines()).toEqual(['¡Buenos días!', 'Quiero dos billetes'])
    expect(chat.chat().outcomes[2]).toBe('met')

    line.say('Muy bien.')
    expect(chat.card()).toBeNull()
    await line.answer({ message_id: 3 })
    expect(chat.card()).toEqual({ kind: 'waiting', text: 'Preparing your next goal…' })
    expect(chat.lines()).toEqual(['¡Buenos días!', 'Quiero dos billetes', 'Muy bien.'])

    await next.answer(NEXT_GOAL)
    expect(chat.card()).toMatchObject({ goal: WINDOW, isMet: false })
  })

  it('sends the round it was given, and reads the reply aloud', async () => {
    const chat = await openChat()

    await say(chat)

    expect(mocked.attempt).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ round: 1, content: 'Quiero dos billetes' })
    )
    expect(chat.chat().audio.source).toBe('/api/audio/tts/3')
  })

  it('empties the box and turns it off as soon as the attempt is sent', async () => {
    mocked.attempt.mockReturnValue(held<guided.GuidedState>().promise)
    const chat = await openChat()

    await say(chat)

    expect(chat.chat().box.text).toBe('')
    expect(chat.chat().screen).toMatchObject({ isBoxOn: false, canSend: false })
  })

  it('announces the goal, that it got across, and what is being made', async () => {
    const line = holdLine()
    const chat = await openChat()
    const announced = () => chat.chat().announcer.announcement?.text
    expect(announced()).toBe(`You want to say: ${TICKETS.text}`)

    await say(chat)
    expect(announced()).toBe('Got it across')

    mocked.goal.mockReturnValueOnce(held<guided.GuidedState>().promise)
    await line.answer({ message_id: 3 })
    expect(announced()).toBe('Preparing your next goal…')
  })

  it('returns focus to the box with the next goal, if sending took it away', async () => {
    const chat = await openChat()
    expect(chat.chat().box.isFocusWanted).toBe(false)

    await say(chat)

    expect(chat.chat().box.isFocusWanted).toBe(true)
  })

  it('leaves focus where the learner has put it meanwhile', async () => {
    const line = holdLine()
    const chat = await openChat()
    await say(chat)
    const elsewhere = document.body.appendChild(document.createElement('button'))
    elsewhere.focus()

    await line.answer({ message_id: 3 })

    expect(chat.card()).toMatchObject({ goal: WINDOW })
    expect(chat.chat().box.isFocusWanted).toBe(false)
    elsewhere.remove()
  })

  it('with review off, sends the heard words alone and keeps the typed ones', async () => {
    setReview(false)
    const chat = await openChat()
    chat.type('Hola,')

    await chat.speak('Quiero dos billetes')

    expect(mocked.attempt.mock.lastCall![1].content).toBe('Quiero dos billetes')
    expect(chat.chat().box.text).toBe('Hola,')
  })
})

describe('useGuidedPractice — an attempt that is refused or lost (data-model §6)', () => {
  const REFUSED = new guided.RefusedError(409, 'The chat has changed. Check it and send again.')

  it('puts a refused attempt back, says why, and sends the new round next', async () => {
    mocked.attempt.mockRejectedValueOnce(REFUSED)
    mocked.read.mockResolvedValue({ ...ANSWERING, round: 2, state_number: 3 })
    const chat = await openChat()

    await say(chat)
    expect(chat.chat().box.text).toBe('Quiero dos billetes')
    expect(chat.chat().error).toBe('The chat has changed. Check it and send again.')

    await chat.submit()
    expect(mocked.attempt.mock.lastCall![1].round).toBe(2)
  })

  it('puts heard words back in the box when review is off', async () => {
    setReview(false)
    mocked.attempt.mockRejectedValueOnce(REFUSED)
    mocked.read.mockResolvedValue(ANSWERING)
    const chat = await openChat()
    chat.type('Hola,')

    await chat.speak('dos billetes')

    expect(chat.chat().box.text).toBe('Hola, dos billetes')
  })

  it('follows an attempt that arrived and joined, and loads the transcript first', async () => {
    mocked.attempt.mockRejectedValueOnce(LOST)
    mocked.read.mockResolvedValue(JOINED_BEFORE)
    const chat = await openChat()
    mocked.messages.mockResolvedValue([HELLO, SAID])

    await say(chat)

    expect(chat.lines()).toEqual(['¡Buenos días!', 'Quiero dos billetes', 'Muy bien.'])
    expect(chat.chat().box.text).toBe('')
    expect(chat.card()).toMatchObject({ goal: WINDOW })
  })

  it('shows and announces that it got across when only a read tells so', async () => {
    mocked.attempt.mockRejectedValueOnce(LOST)
    mocked.read.mockResolvedValue(JOINED_BEFORE)
    const chat = await openChat()
    mocked.messages.mockResolvedValue([HELLO, SAID])
    holdLine()

    await say(chat)

    expect(chat.card()).toMatchObject({ kind: 'goal', goal: TICKETS, isMet: true })
    expect(chat.chat().announcer.announcement?.text).toBe('Got it across')
  })

  it('waits for an attempt that arrived and is still being checked', async () => {
    mocked.attempt.mockImplementationOnce(async (_id, { attempt_id, content }) => {
      const attempt = { attempt_id, content, state: 'checking' as const }
      const rest = { feedback: null, marks: [], replaces_message_id: null }
      mocked.read.mockResolvedValue({
        ...ANSWERING,
        next_step: 'check',
        attempt: { ...attempt, ...rest },
        state_number: 3,
      })
      throw LOST
    })
    const chat = await openChat()
    await say(chat)
    expect(chat.chat().box.text).toBe('')
    expect(chat.chat().error).toBeNull()

    mocked.read.mockResolvedValue(JOINED_BEFORE)
    mocked.messages.mockResolvedValue([HELLO, SAID])
    await oneSecond()

    expect(chat.card()).toMatchObject({ goal: WINDOW })
  })

  it('puts back an attempt that never arrived, and says so', async () => {
    mocked.attempt.mockRejectedValueOnce(LOST)
    mocked.read.mockResolvedValue(ANSWERING)
    const chat = await openChat()

    await say(chat)

    expect(chat.chat().box.text).toBe('Quiero dos billetes')
    expect(chat.chat().error).toBe(NOT_SENT)
    expect(chat.chat().screen.canSend).toBe(true)
  })

  describe('without an answer to the read either', () => {
    const loseAll = async () => {
      mocked.attempt.mockRejectedValueOnce(LOST)
      mocked.read.mockRejectedValueOnce(LOST)
      const chat = await openChat()
      await say(chat)
      return chat
    }

    it('puts the text back, turns Send off and offers Retry', async () => {
      const chat = await loseAll()

      const notice = { message: UNKNOWN, retry: 'state' }
      expect(chat.card()).toEqual({
        kind: 'goal',
        goal: TICKETS,
        isMet: false,
        notice,
        hint: { ...HINT, isOff: true },
        swap: { isWaiting: false, isOff: true, message: null },
        decision: null,
      })
      expect(chat.chat().box.text).toBe('Quiero dos billetes')
      expect(chat.chat().screen).toMatchObject({ isBoxOn: true, canSend: false })
    })

    it('sends nothing meanwhile, also not with Enter or a recording', async () => {
      const chat = await loseAll()

      await chat.submit()

      expect(mocked.attempt).toHaveBeenCalledOnce()
      expect(chat.chat().box.text).toBe('Quiero dos billetes')
    })

    it('takes the text out again when Retry finds that it joined', async () => {
      const chat = await loseAll()
      mocked.read.mockResolvedValue(JOINED_BEFORE)
      mocked.messages.mockResolvedValue([HELLO, SAID])

      await chat.retry()

      expect(chat.chat().box.text).toBe('')
      expect(chat.card()).toMatchObject({ goal: WINDOW })
    })

    it('takes the text out again when Retry finds that it is being checked', async () => {
      const chat = await loseAll()
      const { attempt_id, content } = mocked.attempt.mock.lastCall![1]
      const rest = { feedback: null, marks: [], replaces_message_id: null }
      const attempt = { attempt_id, content, state: 'checking' as const, ...rest }
      mocked.read.mockResolvedValue({ ...ANSWERING, next_step: 'check', attempt })

      await chat.retry()

      expect(chat.chat().box.text).toBe('')
      expect(chat.chat().screen.isBoxOn).toBe(false)
    })

    it('leaves the box alone when the learner has changed it since', async () => {
      const chat = await loseAll()
      chat.type('Quiero tres billetes')
      mocked.read.mockResolvedValue(JOINED_BEFORE)
      mocked.messages.mockResolvedValue([HELLO, SAID])

      await chat.retry()

      expect(chat.chat().box.text).toBe('Quiero tres billetes')
    })

    it('lets the learner send again when Retry finds that it never arrived', async () => {
      const chat = await loseAll()
      mocked.read.mockResolvedValue(ANSWERING)

      await chat.retry()

      expect(chat.chat().box.text).toBe('Quiero dos billetes')
      expect(chat.chat().error).toBe(NOT_SENT)
      expect(chat.chat().screen.canSend).toBe(true)
    })

    it('offers Retry again after another failed read', async () => {
      const chat = await loseAll()
      mocked.read.mockRejectedValueOnce(LOST)

      await chat.retry()

      expect(chat.card()).toMatchObject({ notice: { message: UNKNOWN } })
    })
  })
})

describe('useGuidedPractice — a partner line that fails', () => {
  it('says that the conversation could not be started, and why, and tries again', async () => {
    mocked.resume.mockResolvedValue(guidedState())
    mocked.messages.mockResolvedValue([])
    mocked.goal.mockResolvedValue(ANSWERING)
    mocked.line.mockRejectedValueOnce(new guided.LineFailedError('Ollama is not running.'))
    const { card, retry } = await openChat()
    const message = 'The conversation could not be started. Ollama is not running.'
    expect(card()).toEqual({ kind: 'failed', message, retry: 'opening' })

    await retry()

    expect(card()).toMatchObject({ goal: TICKETS })
  })

  it('says only that it could not be started when the connection was lost', async () => {
    mocked.resume.mockResolvedValue(guidedState())
    mocked.messages.mockResolvedValue([])
    mocked.line.mockRejectedValueOnce(LOST)

    const { card } = await openChat()

    expect(card()).toMatchObject({ message: 'The conversation could not be started.' })
  })

  it('removes the part of a reply that failed, keeps the message, and tries again', async () => {
    const line = holdLine()
    const chat = await openChat()
    await say(chat)
    line.say('Muy ')

    await line.fail(new guided.LineFailedError('Ollama is not running.'))
    expect(chat.lines()).toEqual(['¡Buenos días!', 'Quiero dos billetes'])
    expect(chat.card()).toEqual({
      ...{ kind: 'failed', message: 'Ollama is not running.', retry: 'reply' },
    })

    await chat.retry()
    expect(chat.card()).toMatchObject({ goal: WINDOW })
  })

  it('follows the saved conversation when a reply came too late, and plays nothing', async () => {
    const line = holdLine()
    const chat = await openChat()
    await say(chat)
    line.say('Muy ')
    mocked.read.mockResolvedValue(NEXT_GOAL)
    mocked.messages.mockResolvedValue([HELLO, SAID, REPLY])

    await line.answer({ message_id: null, is_superseded: true })

    expect(chat.lines()).toEqual(['¡Buenos días!', 'Quiero dos billetes', 'Muy bien.'])
    expect(chat.card()).toMatchObject({ goal: WINDOW })
    expect(chat.chat().audio.source).toBeNull()
  })

  it('offers Retry when the saved conversation cannot be read then', async () => {
    const line = holdLine()
    const chat = await openChat()
    await say(chat)
    mocked.read.mockRejectedValueOnce(LOST)

    await line.answer({ message_id: null, is_superseded: true })

    expect(chat.card()).toEqual({
      ...{ kind: 'failed', message: 'The connection was lost.', retry: 'state' },
    })
  })

  describe('because another reply is on its way', () => {
    const BUSY = new guided.RefusedError(409, 'A reply is still on its way. Wait for it to finish.')
    const reopenWhileReplying = () => {
      mocked.resume.mockResolvedValue(JOINED_BEFORE)
      mocked.messages.mockResolvedValue([HELLO, SAID])
      mocked.read.mockResolvedValue(JOINED_BEFORE)
      mocked.line.mockRejectedValueOnce(BUSY)
      return openChat()
    }

    it('reads the state every second until that reply is there', async () => {
      const { card, lines } = await reopenWhileReplying()
      await oneSecond(2)
      expect(card()).toBeNull()

      mocked.read.mockResolvedValue(GOAL_DUE)
      mocked.messages.mockResolvedValue([HELLO, SAID, REPLY])
      await oneSecond()

      expect(lines()).toEqual(['¡Buenos días!', 'Quiero dos billetes', 'Muy bien.'])
      expect(card()).toMatchObject({ goal: WINDOW })
      expect(mocked.line).toHaveBeenCalledOnce()
    })

    it('leaves no empty bubble when the chat was ended elsewhere', async () => {
      mocked.resume.mockResolvedValue(JOINED_BEFORE)
      mocked.messages.mockResolvedValue([HELLO, SAID])
      mocked.line.mockRejectedValueOnce(LOST)
      const { lines, retry, card } = await openChat()
      mocked.line.mockRejectedValueOnce(
        new guided.RefusedError(409, 'This conversation has ended.')
      )
      mocked.read.mockResolvedValue({ ...JOINED_BEFORE, next_step: 'none', state_number: 5 })

      await retry()

      expect(card()).toBeNull()
      expect(lines()).toEqual(['¡Buenos días!', 'Quiero dos billetes'])
    })

    it('offers Retry after ten reads', async () => {
      const { card, retry } = await reopenWhileReplying()

      await oneSecond(12)
      expect(mocked.read).toHaveBeenCalledTimes(10)
      expect(card()).toMatchObject({ kind: 'failed', retry: 'reply', message: BUSY.message })

      await retry()
      expect(card()).toMatchObject({ goal: WINDOW })
    })
  })
})

describe('useGuidedPractice — hints (012 US4)', () => {
  const FAILED = 'The hint could not be loaded. Please try again.'
  const hinted = (opened: 0 | 1 | 2 | 3, over: Partial<guided.GuidedState> = {}) => ({
    ...{ ...ANSWERING, goal: withHints(TICKETS, opened), state_number: 2 + opened },
    ...over,
  })
  const hintOf = (chat: Awaited<ReturnType<typeof openChat>>) => {
    const card = chat.card()
    return card?.kind === 'goal' ? card.hint : undefined
  }
  const announced = (chat: Awaited<ReturnType<typeof openChat>>) =>
    chat.chat().announcer.announcement?.text

  it('opens one more each time, and announces the new one', async () => {
    const chat = await openChat()
    mocked.hints.mockResolvedValueOnce(hinted(1)).mockResolvedValueOnce(hinted(2))

    await chat.openHint()
    expect(mocked.hints).toHaveBeenLastCalledWith(7, 5, 1)
    expect(chat.card()).toMatchObject({ goal: withHints(TICKETS, 1) })
    expect(announced(chat)).toContain('dos billetes: two tickets')

    await chat.openHint()
    expect(mocked.hints).toHaveBeenLastCalledWith(7, 5, 2)
    expect(announced(chat)).toBe('It could start: Quiero dos billetes…')
  })

  it('says that a hint is made, ignores a second press, and leaves the box on', async () => {
    mocked.hints.mockReturnValue(held<guided.GuidedState>().promise)
    const chat = await openChat()

    await chat.openHint()
    await chat.openHint()

    expect(mocked.hints).toHaveBeenCalledOnce()
    expect(announced(chat)).toBe('Preparing a hint…')
    expect(chat.chat().screen).toMatchObject({ isBoxOn: true, canSend: true })
  })

  it('announces the goal, not old hints, on a reopened chat', async () => {
    mocked.resume.mockResolvedValue(hinted(2))

    const chat = await openChat()

    expect(chat.card()).toMatchObject({ goal: withHints(TICKETS, 2) })
    expect(announced(chat)).toBe(`You want to say: ${TICKETS.text}`)
  })

  it('says that a hint could not be loaded, and opens it when asked again', async () => {
    const chat = await openChat()
    mocked.hints.mockRejectedValueOnce(new guided.RefusedError(502, 'Unusable.'))

    await chat.openHint()
    expect(hintOf(chat)).toMatchObject({ label: 'Hint', message: FAILED })
    expect(announced(chat)).toBe(FAILED)

    mocked.hints.mockResolvedValueOnce(hinted(1))
    await chat.openHint()
    expect(hintOf(chat)).toMatchObject({ label: 'Next hint: how it starts', message: null })
  })

  it('adds what the provider says after a 503', async () => {
    const chat = await openChat()
    mocked.hints.mockRejectedValueOnce(new guided.RefusedError(503, 'Ollama is not running.'))

    await chat.openHint()

    expect(hintOf(chat)).toMatchObject({ message: `${FAILED} Ollama is not running.` })
  })

  it('reads the state after a lost connection: the hint may have been opened', async () => {
    const chat = await openChat()
    mocked.hints.mockRejectedValue(LOST)
    mocked.read.mockResolvedValueOnce(hinted(1))
    await chat.openHint()
    expect(hintOf(chat)).toMatchObject({ label: 'Next hint: how it starts', message: null })

    mocked.read.mockResolvedValueOnce(hinted(1))
    await chat.openHint()
    expect(hintOf(chat)).toMatchObject({ message: FAILED })

    mocked.read.mockRejectedValueOnce(LOST)
    await chat.openHint()
    expect(hintOf(chat)).toMatchObject({ message: FAILED })
  })

  it('says nothing about a hint for a goal that has gone', async () => {
    const hint = held<guided.GuidedState>()
    mocked.hints.mockReturnValueOnce(hint.promise)
    mocked.read.mockResolvedValue(NEXT_GOAL)
    const chat = await openChat()
    await chat.openHint()
    await say(chat)
    expect(chat.card()).toMatchObject({ goal: WINDOW, hint: { label: 'Hint', isWaiting: false } })

    await hint.fail(LOST)

    expect(hintOf(chat)).toEqual({ label: 'Hint', isWaiting: false, isOff: false, message: null })
  })

  it('shows an attempt once when a hint is the first to tell that it joined', async () => {
    const check = held<guided.GuidedState>()
    mocked.attempt.mockReturnValueOnce(check.promise)
    mocked.hints.mockResolvedValue({ ...JOINED_BEFORE })
    const chat = await openChat()
    mocked.messages.mockResolvedValue([HELLO, SAID])
    await say(chat)
    await chat.openHint()
    expect(mocked.line).not.toHaveBeenCalled()

    await check.answer(JOINED)

    expect(chat.lines()).toEqual(['¡Buenos días!', 'Quiero dos billetes', 'Muy bien.'])
    expect(mocked.line).toHaveBeenCalledOnce()
  })

  it('follows the chat when a hint shows that it went on elsewhere', async () => {
    const chat = await openChat()
    mocked.hints.mockResolvedValue(GOAL_DUE)
    mocked.messages.mockResolvedValue([HELLO, SAID, REPLY])

    await chat.openHint()

    expect(chat.lines()).toEqual(['¡Buenos días!', 'Quiero dos billetes', 'Muy bien.'])
    expect(chat.card()).toMatchObject({ goal: WINDOW })
  })

  it('reads the phrase aloud', async () => {
    mocked.resume.mockResolvedValue(hinted(3))
    const chat = await openChat()

    act(() => chat.chat().listenToPhrase?.())
    await act(() => vi.advanceTimersByTimeAsync(1))

    expect(chat.chat().audio.source).toBe('/api/guided/7/goals/5/speech')
  })
})

it('offers no Listen without the voice (FR-050)', async () => {
  const spanish = { language_id: 'es', is_voice_installed: false }
  vi.mocked(api.getPracticeLanguages).mockResolvedValue([spanish as api.PracticeLanguageOption])
  mocked.resume.mockResolvedValue({ ...ANSWERING, goal: withHints(TICKETS, 3) })

  const chat = await openChat()

  expect(chat.chat().listenToPhrase).toBeUndefined()
})

describe('useGuidedPractice — a check that cannot be read', () => {
  const CHECKING = { ...ANSWERING, next_step: 'check' as const }
  const openChecking = () => {
    mocked.resume.mockResolvedValue(CHECKING)
    return openChat()
  }

  it('offers Retry after three failed reads in a row, and then goes on', async () => {
    mocked.read.mockRejectedValue(LOST)
    const { card, retry } = await openChecking()
    await oneSecond(2)
    expect(card()).toMatchObject({ kind: 'goal', notice: null })

    await oneSecond()
    const notice = { message: 'The connection was lost.', retry: 'state' }
    expect(card()).toMatchObject({ kind: 'goal', goal: TICKETS, notice })
    await oneSecond(3)
    expect(mocked.read).toHaveBeenCalledTimes(3)

    mocked.read.mockResolvedValue(JOINED_BEFORE)
    mocked.messages.mockResolvedValue([HELLO, SAID])
    await retry()
    expect(card()).toMatchObject({ goal: WINDOW, notice: null })
  })

  it('counts only failures in a row', async () => {
    const twice = () => mocked.read.mockRejectedValueOnce(LOST).mockRejectedValueOnce(LOST)
    twice().mockResolvedValueOnce(CHECKING)
    twice().mockResolvedValue(CHECKING)
    const { card } = await openChecking()

    await oneSecond(6)

    expect(card()).toMatchObject({ kind: 'goal', notice: null })
  })
})

describe('useGuidedPractice — a goal that cannot be loaded (FR-042)', () => {
  const failGoal = async (...errors: Error[]) => {
    mocked.resume.mockResolvedValue(GOAL_DUE)
    mocked.messages.mockResolvedValue([HELLO, SAID, REPLY])
    errors.forEach((error) => mocked.goal.mockRejectedValueOnce(error))
    mocked.read.mockResolvedValue(GOAL_DUE)
    return openChat()
  }

  it('adds what the provider says after a 503', async () => {
    const { card } = await failGoal(new guided.RefusedError(503, 'Ollama is not running.'))

    const message = `${GOAL_FAILED} Ollama is not running.`
    expect(card()).toEqual({ kind: 'failed', message, retry: 'goal' })
  })

  it('adds nothing after a 502, keeps the line, and Retry brings the goal', async () => {
    const chat = await failGoal(new guided.RefusedError(502, 'The answer could not be used.'))
    expect(chat.card()).toMatchObject({ message: GOAL_FAILED })
    expect(chat.lines()).toContain('Muy bien.')

    await chat.retry()

    expect(chat.card()).toMatchObject({ goal: WINDOW })
  })

  it('reads the state after a lost connection, and follows it', async () => {
    const { card } = await failGoal(LOST)

    expect(mocked.read).toHaveBeenCalledOnce()
    expect(card()).toMatchObject({ goal: WINDOW })
  })

  it('does not try for ever when the connection keeps getting lost', async () => {
    const { card } = await failGoal(LOST, LOST)

    expect(card()).toMatchObject({ kind: 'failed', message: GOAL_FAILED })
  })

  it('shows no goal when the chat has ended elsewhere', async () => {
    mocked.goal.mockRejectedValueOnce(new guided.RefusedError(409, 'This conversation has ended.'))
    mocked.resume.mockResolvedValue(GOAL_DUE)
    mocked.messages.mockResolvedValue([HELLO, SAID, REPLY])
    mocked.read.mockResolvedValue({ ...GOAL_DUE, next_step: 'none', state_number: 5 })

    const { card } = await openChat()

    expect(card()).toBeNull()
  })
})

describe('useGuidedPractice — answers that come too late', () => {
  it('ignores an answer that is older than the last one', async () => {
    mocked.goal.mockResolvedValueOnce({ ...NEXT_GOAL, goal: TICKETS, last_message_id: 1 })
    const chat = await openChat()

    await say(chat)

    expect(chat.card()).toMatchObject({ goal: WINDOW })
  })

  it('changes nothing once End Chat is pressed', async () => {
    const line = holdLine()
    const chat = await openChat()
    await say(chat)

    act(() => chat.chat().stop())
    line.say('Muy ')
    await line.answer({ message_id: 3 })

    expect(chat.lines()).not.toContain('Muy ')
    expect(chat.chat().screen).toEqual(ENDED_SCREEN)
    expect(mocked.goal).not.toHaveBeenCalled()
  })

  it('stops reading the state once the learner has left', async () => {
    mocked.resume.mockResolvedValue({ ...ANSWERING, next_step: 'check' })
    mocked.read.mockResolvedValue({ ...ANSWERING, next_step: 'check' })
    const { unmount } = await openChat()
    await oneSecond()
    const reads = mocked.read.mock.calls.length

    unmount()
    await oneSecond(3)

    expect(mocked.read.mock.calls.length).toBe(reads)
  })
})

const CONTINUED = {
  ...{ ...JOINED, outcomes: { 2: 'continued' as const }, state_number: 5 },
}
/** Try again was answered: nothing is pending, in the next round. */
const DROPPED = { ...ANSWERING, round: 2, state_number: 5 }

describe('useGuidedPractice — the meaning is checked (012 US5; G7, G8)', () => {
  it('moves the words to the attempt, and says that they are checked', async () => {
    const check = held<guided.GuidedState>()
    mocked.attempt.mockReturnValueOnce(check.promise)
    const chat = await openChat()

    await say(chat)
    const attempt = { content: 'Quiero dos billetes', isChecking: true }
    expect(chat.chat().screen.attempt).toEqual(attempt)
    expect(chat.chat().box.text).toBe('')
    expect(chat.announced()).toBe('Checking your meaning…')
    expect(chat.lines()).toEqual(['¡Buenos días!'])

    await check.answer(MISSED)
    expect(chat.chat().screen.attempt).toEqual({ ...attempt, isChecking: false })
    expect(chat.decision()).toMatchObject({ kind: 'missed', feedback: NEARLY })
    expect(chat.announced()).toBe(NEARLY)
    expect(chat.lines()).toEqual(['¡Buenos días!'])
    expect(mocked.line).not.toHaveBeenCalled()
  })

  it('announces the same feedback again after another miss', async () => {
    mocked.attempt.mockResolvedValueOnce(MISSED)
    const chat = await openChat()
    await say(chat)
    const check = held<guided.GuidedState>()
    mocked.attempt.mockReturnValueOnce(check.promise)

    await say(chat, 'Dos billetes')
    expect(chat.announced()).toBe('Checking your meaning…')
    await check.answer({ ...MISSED, state_number: 6 })

    expect(chat.announced()).toBe(NEARLY)
  })

  it('shows a reopened chat with its attempt, and looks every second for the result', async () => {
    mocked.resume.mockResolvedValue(CHECKING)
    mocked.read.mockResolvedValue(CHECKING)
    const chat = await openChat()
    expect(chat.chat().screen.attempt).toMatchObject({ isChecking: true })
    expect(chat.announced()).toBe('Checking your meaning…')

    await oneSecond(2)
    expect(mocked.read).toHaveBeenCalledTimes(2)
    mocked.read.mockResolvedValue(MISSED)
    await oneSecond()
    expect(chat.decision()).toMatchObject({ feedback: NEARLY })

    await oneSecond(3)
    expect(mocked.read).toHaveBeenCalledTimes(3)
  })

  it('goes on by itself when a look finds that the attempt joined', async () => {
    mocked.resume.mockResolvedValue(CHECKING)
    mocked.read.mockResolvedValue(JOINED_BEFORE)
    const line = holdLine()
    const chat = await openChat()
    mocked.messages.mockResolvedValue([HELLO, SAID])

    await oneSecond()
    expect(chat.lines()).toEqual(['¡Buenos días!', 'Quiero dos billetes'])
    expect(chat.chat().screen.attempt).toBeNull()
    expect(chat.announced()).toBe('Got it across')

    await line.answer({ message_id: 3 })
    expect(chat.card()).toMatchObject({ goal: WINDOW })
  })

  it('does not look while its own request waits for the check', async () => {
    mocked.attempt.mockReturnValueOnce(held<guided.GuidedState>().promise)
    const chat = await openChat()

    await say(chat)
    await oneSecond(5)

    expect(mocked.read).not.toHaveBeenCalled()
  })

  it('opens a hint during the check, and keeps the attempt', async () => {
    const check = held<guided.GuidedState>()
    mocked.attempt.mockReturnValueOnce(check.promise)
    mocked.hints.mockResolvedValue({ ...CHECKING, goal: withHints(TICKETS, 1) })
    const chat = await openChat()
    await say(chat)

    await chat.openHint()
    expect(chat.card()).toMatchObject({ goal: { hints_opened: 1 } })
    expect(chat.chat().screen.attempt).toMatchObject({ isChecking: true })
    await oneSecond(2)
    expect(mocked.read).not.toHaveBeenCalled()

    await check.answer({ ...MISSED, goal: withHints(TICKETS, 1) })
    expect(chat.decision()).toMatchObject({ kind: 'missed' })
  })

  it('shows a hint that comes after the feedback', async () => {
    const hint = held<guided.GuidedState>()
    mocked.hints.mockReturnValueOnce(hint.promise)
    mocked.attempt.mockResolvedValueOnce(MISSED)
    const chat = await openChat()
    await chat.openHint()
    await say(chat)

    await hint.answer({ ...MISSED, goal: withHints(TICKETS, 1), state_number: 5 })

    expect(chat.card()).toMatchObject({ goal: { hints_opened: 1 }, decision: { kind: 'missed' } })
  })

  it('replaces a missed attempt that is followed by a new one (G8, FR-059)', async () => {
    mocked.resume.mockResolvedValue(MISSED)
    const chat = await openChat()

    await say(chat, 'Quiero dos billetes para mañana')

    expect(mocked.drop).not.toHaveBeenCalled()
    expect(chat.card()).toMatchObject({ goal: WINDOW })
    expect(chat.chat().screen.attempt).toBeNull()
  })

  it('keeps the missed attempt when the new one never arrived', async () => {
    const before = { ...MISSED, attempt: { ...MISSED.attempt!, attempt_id: 'a0' } }
    mocked.resume.mockResolvedValue(before)
    mocked.attempt.mockRejectedValueOnce(LOST)
    mocked.read.mockResolvedValue(before)
    const chat = await openChat()

    await say(chat, 'Mañana')

    expect(chat.chat().box.text).toBe('Mañana')
    expect(chat.chat().screen.attempt).toMatchObject({ content: 'Quiero dos billetes' })
    expect(chat.decision()).toMatchObject({ kind: 'missed' })
  })
})

describe('useGuidedPractice — Try again (FR-059; G9)', () => {
  const missed = async (state: guided.GuidedState = MISSED) => {
    mocked.resume.mockResolvedValue(state)
    return openChat()
  }

  it('puts the words back with focus, and clears the feedback at once', async () => {
    mocked.drop.mockReturnValue(held<guided.GuidedState>().promise)
    const chat = await missed({ ...MISSED, goal: withHints(TICKETS, 2) })

    await chat.tryAgain()

    expect(mocked.drop).toHaveBeenCalledWith(7, 'a1')
    expect(chat.chat().box).toMatchObject({ text: 'Quiero dos billetes', isFocusWanted: true })
    expect(chat.chat().screen).toMatchObject({ attempt: null, isBoxOn: true, canSend: false })
    expect(chat.card()).toMatchObject({ goal: { hints_opened: 2 }, decision: null })
  })

  it('lets the learner send again once that is answered, in the new round', async () => {
    const drop = held<guided.GuidedState>()
    mocked.drop.mockReturnValue(drop.promise)
    const chat = await missed()
    await chat.tryAgain()
    await chat.submit()
    expect(mocked.attempt).not.toHaveBeenCalled()

    await drop.answer(DROPPED)
    await chat.submit()

    expect(mocked.attempt.mock.lastCall![1]).toMatchObject({ round: 2 })
  })

  it('keeps typed text in front', async () => {
    mocked.drop.mockResolvedValue(DROPPED)
    const chat = await missed()
    chat.type('Hola,')

    await chat.tryAgain()

    expect(chat.chat().box.text).toBe('Hola, Quiero dos billetes')
  })

  it('takes the place of heard text that was waiting, but not of what was typed before', async () => {
    mocked.drop.mockResolvedValue(DROPPED)
    const chat = await missed()
    chat.type('Hola,')
    await chat.speak('una cosa')
    expect(chat.chat().box.text).toBe('Hola, una cosa')

    await chat.tryAgain()
    expect(chat.chat().box.text).toBe('Hola, Quiero dos billetes')

    await chat.speak('tres')
    expect(chat.chat().box.text).toBe('Hola, tres')
  })

  it('stays silent: the learner has heard this goal', async () => {
    mocked.attempt.mockResolvedValueOnce(MISSED)
    mocked.drop.mockResolvedValue(DROPPED)
    const chat = await openChat()
    await say(chat)

    await chat.tryAgain()

    expect(chat.announced()).toBe(NEARLY)
  })

  it('reads the state after a lost connection, and does not bring the attempt back', async () => {
    mocked.drop.mockRejectedValue(LOST)
    mocked.read.mockResolvedValue(DROPPED)
    const chat = await missed()

    await chat.tryAgain()

    expect(chat.chat().screen).toMatchObject({ attempt: null, canSend: true })
    expect(chat.chat().box.text).toBe('Quiero dos billetes')
  })

  it('keeps Send off, with Retry, when that cannot be read either', async () => {
    mocked.drop.mockRejectedValue(LOST)
    mocked.read.mockRejectedValueOnce(LOST).mockResolvedValue(DROPPED)
    const chat = await missed()

    await chat.tryAgain()
    expect(chat.card()).toMatchObject({ notice: { message: UNKNOWN, retry: 'state' } })
    expect(chat.chat().screen).toMatchObject({ isBoxOn: true, canSend: false })

    await chat.retry()
    expect(chat.chat().screen.canSend).toBe(true)
    expect(chat.chat().box.text).toBe('Quiero dos billetes')
  })

  it('leaves the box alone when a late hint still tells of the attempt', async () => {
    const hint = held<guided.GuidedState>()
    mocked.hints.mockReturnValueOnce(hint.promise)
    mocked.attempt.mockResolvedValueOnce(MISSED)
    mocked.drop.mockResolvedValue(DROPPED)
    const chat = await openChat()
    await chat.openHint()
    await say(chat)
    await chat.tryAgain()
    chat.type('Quiero dos billetes para mañana')

    await hint.answer({ ...MISSED, goal: withHints(TICKETS, 1) })

    expect(chat.chat().box.text).toBe('Quiero dos billetes para mañana')
    expect(chat.chat().screen).toMatchObject({ attempt: null, canSend: true })
  })
})

describe('useGuidedPractice — Continue and Retry (FR-058, FR-062)', () => {
  const opened = async (state: guided.GuidedState) => {
    mocked.resume.mockResolvedValue(state)
    return openChat()
  }

  it.each([
    ['a miss', MISSED],
    ['native words', NATIVE],
    ['a failed check', FAILED_CHECK],
  ])('Continue after %s: a normal message, not "Got it across", and a reply', async (_n, state) => {
    mocked.goOn.mockResolvedValue(CONTINUED)
    const line = holdLine()
    const chat = await opened(state)

    await chat.goOn()
    expect(mocked.goOn).toHaveBeenCalledWith(7, 'a1')
    expect(chat.chat().screen).toMatchObject({ card: null, attempt: null })
    expect(chat.lines()).toEqual(['¡Buenos días!', 'Quiero dos billetes', ''])
    expect(chat.chat().outcomes[2]).toBe('continued')

    await line.answer({ message_id: 3 })
    expect(chat.card()).toMatchObject({ goal: WINDOW })
  })

  it('Continue is sent once, however often it is pressed', async () => {
    mocked.goOn.mockReturnValue(held<guided.GuidedState>().promise)
    const chat = await opened(MISSED)

    await chat.goOn()
    await chat.goOn()
    await chat.tryAgain()

    expect(mocked.goOn).toHaveBeenCalledOnce()
    expect(mocked.drop).not.toHaveBeenCalled()
  })

  it('Continue goes on when only a read tells that it worked', async () => {
    mocked.goOn.mockRejectedValue(LOST)
    mocked.read.mockResolvedValue({ ...CONTINUED, joined: null })
    const chat = await opened(MISSED)
    mocked.messages.mockResolvedValue([HELLO, SAID])

    await chat.goOn()

    expect(chat.card()).toMatchObject({ goal: WINDOW })
    expect(chat.chat().error).toBeNull()
  })

  it('Continue can be pressed again when it never arrived', async () => {
    mocked.goOn.mockRejectedValueOnce(LOST).mockResolvedValue(CONTINUED)
    mocked.read.mockResolvedValue(MISSED)
    const chat = await opened(MISSED)

    await chat.goOn()
    expect(chat.chat().error).toBe('The connection was lost.')
    expect(chat.decision()).toMatchObject({ kind: 'missed' })

    await chat.goOn()
    expect(chat.chat().error).toBeNull()
    expect(chat.card()).toMatchObject({ goal: WINDOW })
  })

  it('a failed check: says so, keeps the words, and Retry checks them again', async () => {
    const check = held<guided.GuidedState>()
    mocked.checkAgain.mockReturnValueOnce(check.promise)
    mocked.attempt.mockResolvedValueOnce(FAILED_CHECK)
    const chat = await openChat()
    await say(chat)
    expect(chat.announced()).toBe(CHECK_FAILED)
    expect(chat.chat().box.text).toBe('')

    await chat.checkAgain()
    expect(mocked.checkAgain).toHaveBeenCalledWith(7, 'a1')
    expect(chat.chat().screen).toMatchObject({
      attempt: { content: 'Quiero dos billetes', isChecking: true },
      isBoxOn: false,
    })

    await check.answer({ ...JOINED, state_number: 6 })
    expect(chat.card()).toMatchObject({ goal: WINDOW })
  })

  it('Retry says that it checks, also after another attempt was lost', async () => {
    const failed = { ...FAILED_CHECK, attempt: { ...FAILED_CHECK.attempt!, attempt_id: 'a0' } }
    mocked.attempt.mockResolvedValueOnce(failed).mockRejectedValueOnce(LOST)
    mocked.read.mockResolvedValue(failed)
    mocked.checkAgain.mockReturnValueOnce(held<guided.GuidedState>().promise)
    const chat = await openChat()
    await say(chat)
    await say(chat, 'Bravo')

    await chat.checkAgain()

    expect(chat.chat().screen.attempt).toEqual({ content: 'Quiero dos billetes', isChecking: true })
    expect(chat.announced()).toBe('Checking your meaning…')
  })

  it('Retry shows the words that it checks, also when another tab has sent them', async () => {
    const other = { ...FAILED_CHECK.attempt!, attempt_id: 'b1', content: 'Hola' }
    mocked.attempt.mockResolvedValueOnce(FAILED_CHECK)
    mocked.hints.mockResolvedValue({ ...FAILED_CHECK, attempt: other, state_number: 9 })
    mocked.checkAgain.mockReturnValueOnce(held<guided.GuidedState>().promise)
    const chat = await openChat()
    await say(chat)
    await chat.openHint()

    await chat.checkAgain()

    expect(mocked.checkAgain).toHaveBeenCalledWith(7, 'b1')
    expect(chat.chat().screen.attempt).toEqual({ content: 'Hola', isChecking: true })
  })

  it('Retry looks for the result when its connection is lost', async () => {
    mocked.checkAgain.mockRejectedValueOnce(LOST)
    mocked.read.mockResolvedValue({ ...CHECKING, state_number: 5 })
    const chat = await opened(FAILED_CHECK)

    await chat.checkAgain()
    expect(chat.chat().screen.attempt).toMatchObject({ isChecking: true })
    mocked.read.mockResolvedValue({ ...MISSED, state_number: 6 })
    await oneSecond()

    expect(chat.decision()).toMatchObject({ kind: 'missed' })
  })

  it('offers only Retry for the state when nothing can be read', async () => {
    mocked.goOn.mockRejectedValue(LOST)
    mocked.read.mockRejectedValueOnce(LOST)
    const chat = await opened(MISSED)

    await chat.goOn()

    const notice = { message: 'The connection was lost.', retry: 'state' }
    expect(chat.card()).toMatchObject({ notice, decision: null })
  })
})

describe('useGuidedPractice — requests that meet (review of 5B)', () => {
  const loseAttempt = async (
    beforeSending?: (chat: Awaited<ReturnType<typeof openChat>>) => Promise<void>
  ) => {
    mocked.attempt.mockRejectedValueOnce(LOST)
    mocked.read.mockRejectedValueOnce(LOST)
    const chat = await openChat()
    await beforeSending?.(chat)
    await say(chat)
    return chat
  }

  it('asks for no hint while the state is unknown', async () => {
    const chat = await loseAttempt()

    await chat.openHint()

    expect(mocked.hints).not.toHaveBeenCalled()
  })

  it('leaves it to Retry to go on when a hint on its way tells that the attempt joined', async () => {
    const hint = held<guided.GuidedState>()
    mocked.hints.mockReturnValueOnce(hint.promise)
    const chat = await loseAttempt((open) => open.openHint())
    mocked.messages.mockResolvedValue([HELLO, SAID])

    await hint.answer(JOINED_BEFORE)
    expect(chat.card()).toMatchObject({ notice: { retry: 'state' } })
    expect(mocked.line).not.toHaveBeenCalled()

    mocked.read.mockResolvedValue(JOINED_BEFORE)
    await chat.retry()
    expect(mocked.line).toHaveBeenCalledOnce()
    expect(chat.chat().box.text).toBe('')
    expect(chat.lines()).toEqual(['¡Buenos días!', 'Quiero dos billetes', 'Muy bien.'])
  })

  it('keeps a reply that began while an equal answer loaded the transcript', async () => {
    const saved = held<api.Message[]>()
    const check = held<guided.GuidedState>()
    mocked.attempt.mockReturnValueOnce(check.promise)
    mocked.hints.mockResolvedValue(JOINED_BEFORE)
    const line = holdLine()
    const chat = await openChat()
    await say(chat)
    mocked.messages.mockReturnValueOnce(saved.promise)
    await chat.openHint()
    await check.answer(JOINED)
    line.say('Muy ')

    await saved.answer([HELLO, SAID])
    line.say('bien.')

    expect(chat.lines()).toEqual(['¡Buenos días!', 'Quiero dos billetes', 'Muy bien.'])
  })

  it('drops an answer that became outdated while the transcript was loaded', async () => {
    const saved = held<api.Message[]>()
    mocked.hints.mockResolvedValue({ ...GOAL_DUE, state_number: 5 })
    const check = held<guided.GuidedState>()
    mocked.attempt.mockReturnValueOnce(check.promise)
    const chat = await openChat()
    await say(chat)
    mocked.messages.mockReturnValueOnce(saved.promise)
    await chat.openHint()
    mocked.messages.mockResolvedValue([HELLO, SAID, REPLY])
    await check.answer({ ...NEXT_GOAL, state_number: 9 })
    expect(chat.card()).toMatchObject({ goal: WINDOW })

    await saved.answer([HELLO, SAID])

    expect(chat.card()).toMatchObject({ goal: WINDOW })
    // Going back would ask for this goal once more.
    expect(mocked.goal).not.toHaveBeenCalled()
    expect(chat.lines()).toEqual(['¡Buenos días!', 'Quiero dos billetes', 'Muy bien.'])
  })

  it('stops saying that a hint is made once it is open, also if another tab checks', async () => {
    mocked.hints.mockResolvedValue({ ...CHECKING, goal: withHints(TICKETS, 1) })
    mocked.read.mockResolvedValue({ ...CHECKING, goal: withHints(TICKETS, 1) })
    const chat = await openChat()

    await chat.openHint()

    expect(chat.chat().screen.attempt).toMatchObject({ isChecking: true })
    expect(chat.card()).toMatchObject({
      goal: { hints_opened: 1 },
      hint: { isWaiting: false, message: null },
    })
  })

  it('stops what is read aloud when a recording starts', async () => {
    mocked.resume.mockResolvedValue({ ...ANSWERING, goal: withHints(TICKETS, 3) })
    const chat = await openChat()
    act(() => chat.chat().listenToPhrase?.())
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(chat.chat().audio.source).not.toBeNull()

    await act(() => chat.chat().box.startRecording())

    expect(chat.chat().audio.source).toBeNull()
  })
})

describe('useGuidedPractice — something else (012 US7; G12)', () => {
  const OTHER = { ...ANSWERING, goal: { ...TICKETS, id: 8, text: 'Ask for the price.' } }
  const SWAPPED = { ...OTHER, state_number: 5 }
  const SWAP_FAILED = 'Another goal could not be loaded. This one is still here.'
  const NO_SWAP = { swap: { isWaiting: false, message: null } }

  it('says that it is looked for, and then tells the other goal, with focus in the box', async () => {
    const swap = held<guided.GuidedState>()
    mocked.swap.mockReturnValueOnce(swap.promise)
    mocked.resume.mockResolvedValue({ ...ANSWERING, goal: withHints(TICKETS, 1) })
    const chat = await openChat()

    await chat.swap()
    await chat.swap()
    expect(mocked.swap).toHaveBeenCalledOnce()
    expect(mocked.swap).toHaveBeenCalledWith(7, TICKETS.id)
    expect(chat.announced()).toBe('Finding something else…')
    expect(chat.chat().screen).toMatchObject({ isBoxOn: true, canSend: true })

    await swap.answer(SWAPPED)
    expect(chat.card()).toMatchObject({ goal: { id: 8, hints_opened: 0 }, ...NO_SWAP })
    expect(chat.announced()).toBe('You want to say: Ask for the price.')
    expect(chat.chat().box.isFocusWanted).toBe(true)
    expect(chat.lines()).toEqual(['¡Buenos días!'])
  })

  it('keeps the goal and says so when there is no other, with the provider message', async () => {
    mocked.swap.mockRejectedValueOnce(new guided.RefusedError(503, 'Ollama is not running.'))
    mocked.read.mockResolvedValue(ANSWERING)
    const chat = await openChat()

    await chat.swap()

    const message = `${SWAP_FAILED} Ollama is not running.`
    expect(chat.card()).toMatchObject({ goal: TICKETS, swap: { message, isOff: false } })
    expect(chat.announced()).toBe(message)
    expect(chat.chat().box.isFocusWanted).toBe(false)
  })

  it('reads the state after a lost connection: there may be another goal', async () => {
    mocked.swap.mockRejectedValue(LOST)
    mocked.read.mockResolvedValueOnce(ANSWERING).mockResolvedValueOnce(SWAPPED)
    const chat = await openChat()

    await chat.swap()
    expect(chat.card()).toMatchObject({ goal: TICKETS, swap: { message: SWAP_FAILED } })

    await chat.swap()
    expect(chat.card()).toMatchObject({ goal: { id: 8 }, ...NO_SWAP })
  })

  it('an attempt sent meanwhile drops it, however it ends', async () => {
    const swap = held<guided.GuidedState>()
    mocked.swap.mockReturnValueOnce(swap.promise)
    mocked.attempt.mockResolvedValueOnce(MISSED)
    const chat = await openChat()
    await chat.swap()
    await say(chat)

    await swap.fail(new guided.RefusedError(502, 'Unusable.'))

    expect(chat.card()).toMatchObject({ goal: TICKETS, decision: { kind: 'missed' }, swap: null })
    expect(chat.announced()).toBe(NEARLY)
  })

  it('an old one does not end a new one', async () => {
    const [first, second] = [held<guided.GuidedState>(), held<guided.GuidedState>()]
    mocked.swap.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    mocked.attempt.mockResolvedValueOnce(MISSED)
    mocked.drop.mockResolvedValue({ ...ANSWERING, state_number: 6, round: 2 })
    const chat = await openChat()
    await chat.swap()
    await say(chat)
    await chat.tryAgain()
    await chat.swap()

    await first.answer({ ...ANSWERING, state_number: 6, round: 2 })
    expect(chat.card()).toMatchObject({ swap: { isWaiting: true } })

    await second.answer({ ...SWAPPED, state_number: 7 })
    expect(chat.card()).toMatchObject({ goal: { id: 8 } })
  })

  it('gives an attempt back that the swap had overtaken, and shows the new goal', async () => {
    const swap = held<guided.GuidedState>()
    const swapped = { ...SWAPPED, round: 2 }
    mocked.swap.mockReturnValueOnce(swap.promise)
    const refusal = 'The chat has changed. Check it and send again.'
    mocked.attempt.mockRejectedValueOnce(new guided.RefusedError(409, refusal))
    mocked.read.mockResolvedValue(swapped)
    const chat = await openChat()
    await chat.swap()
    await say(chat)

    expect(chat.card()).toMatchObject({ goal: { id: 8 }, decision: null, ...NO_SWAP })
    expect(chat.chat().box.text).toBe('Quiero dos billetes')
    expect(chat.chat().error).toBe(refusal)
    expect(chat.announced()).toBe('You want to say: Ask for the price.')

    await swap.answer(swapped)
    expect(chat.card()).toMatchObject({ goal: { id: 8 }, ...NO_SWAP })
    await chat.submit()
    expect(mocked.attempt.mock.lastCall![1].round).toBe(2)
  })

  it('asks for nothing while an attempt is checked', async () => {
    mocked.attempt.mockReturnValueOnce(held<guided.GuidedState>().promise)
    const chat = await openChat()
    await say(chat)

    await chat.swap()

    expect(mocked.swap).not.toHaveBeenCalled()
  })

  it('a hint for the goal that was swapped says nothing about the new one', async () => {
    const hint = held<guided.GuidedState>()
    mocked.hints.mockReturnValueOnce(hint.promise)
    mocked.swap.mockResolvedValue(SWAPPED)
    const chat = await openChat()
    await chat.openHint()
    await chat.swap()

    await hint.answer({ ...SWAPPED, state_number: 6 })

    expect(chat.card()).toMatchObject({ goal: { id: 8, hints_opened: 0 }, hint: HINT })
  })
})
