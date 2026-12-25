import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ANSWERING,
  guidedState,
  JOINED,
  JOINED_BEFORE,
  MISSED,
  TICKETS,
  WINDOW,
} from '../../hooks/guided/guidedStates.test.utils'
import * as api from '../../services/api'
import * as guided from '../../services/guidedApi'
import GuidedChat from './GuidedChat'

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
    dropAttempt: vi.fn(),
  }
})

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => ({
  ...(await vi.importActual<typeof import('react-router-dom')>('react-router-dom')),
  useNavigate: () => mockNavigate,
}))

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

const never = () => new Promise<never>(() => {})

const renderGuided = async () => {
  render(
    <MemoryRouter>
      <GuidedChat conversation={CONVERSATION} />
    </MemoryRouter>
  )
  await act(async () => {})
}

const field = () => screen.getByRole('textbox', { name: 'Type a message' })
const card = () => screen.getByRole('region', { name: 'Goal' })
const sendText = async (text: string) => {
  fireEvent.change(field(), { target: { value: text } })
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send message' })))
}

const expectAllOff = () => {
  expect(field()).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Start recording' })).toBeDisabled()
}

beforeEach(() => {
  vi.resetAllMocks()
  Element.prototype.scrollIntoView = vi.fn()
  HTMLMediaElement.prototype.pause = vi.fn()
  HTMLMediaElement.prototype.play = vi.fn(async () => {})
  vi.mocked(api.getSettings).mockResolvedValue({} as api.AppSettings)
  vi.mocked(api.getConversationLevels).mockResolvedValue([])
  vi.mocked(api.getPracticeLanguages).mockResolvedValue([])
  vi.mocked(api.getMessages).mockResolvedValue([HELLO])
  vi.mocked(guided.resumeGuided).mockResolvedValue(ANSWERING)
  vi.mocked(guided.sendAttempt).mockResolvedValue(JOINED)
  vi.mocked(guided.streamPartnerLine).mockImplementation(never)
})

describe('GuidedChat — after an answer (review of 4C)', () => {
  const underLine = (text: string) =>
    within(screen.getByText(text).closest('article')!).getByText('Got it across')

  it('draws the tick only under the message that has just joined', async () => {
    const secondSaid = messageOf(4, 'user', 'Sí, junto a la ventana')
    vi.mocked(api.getMessages).mockResolvedValue([HELLO, SAID, REPLY])
    vi.mocked(guided.resumeGuided).mockResolvedValue(NEXT_GOAL)
    vi.mocked(guided.sendAttempt).mockResolvedValue({
      ...NEXT_GOAL,
      ...{
        next_step: 'reply',
        goal: null,
        answered_goal: WINDOW,
        outcomes: { 2: 'met', 4: 'met' },
      },
      ...{ latest_learner_message_id: 4, last_message_id: 4, state_number: 8 },
      joined: { message_id: 4, content: secondSaid.content, withdrawn_message_ids: [] },
    })
    await renderGuided()

    await sendText(secondSaid.content)

    expect(underLine(secondSaid.content)).toHaveClass('motion-tick')
    expect(underLine(SAID.content)).not.toHaveClass('motion-tick')
  })

  it('gives focus to the box when Retry finds that the message never arrived', async () => {
    vi.mocked(guided.sendAttempt).mockRejectedValue(new TypeError('Failed to fetch'))
    vi.mocked(guided.readGuided).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await renderGuided()
    await sendText('Quiero dos billetes')
    const retry = within(card()).getByRole('button', { name: 'Retry' })
    vi.mocked(guided.readGuided).mockResolvedValue(ANSWERING)
    retry.focus()

    await act(async () => fireEvent.click(retry))

    expect(field()).toHaveValue('Quiero dos billetes')
    expect(field()).toHaveFocus()
  })
})

describe('GuidedChat — an attempt', () => {
  const attempt = () => screen.getByRole('article', { name: 'Your attempt, not sent yet' })

  it('stands after the lines while it is checked, with the microphone busy (G7)', async () => {
    vi.mocked(guided.sendAttempt).mockImplementation(never)
    await renderGuided()

    await sendText('Quiero dos billetes')

    const [, last] = screen.getAllByRole('article')
    expect(last).toBe(attempt())
    expect(attempt()).toHaveTextContent('Checking your meaning…')
    expect(field()).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Processing…' })).toBeDisabled()
  })

  it('gives focus to Try again after a miss, and then to the box (G8, G9.1)', async () => {
    let answer: (state: guided.GuidedState) => void = () => {}
    vi.mocked(guided.sendAttempt).mockReturnValue(new Promise((resolve) => (answer = resolve)))
    vi.mocked(guided.dropAttempt).mockResolvedValue({ ...ANSWERING, state_number: 5 })
    await renderGuided()
    // The browser takes focus from a box that is turned off; jsdom does not, so nothing has it here.
    await sendText('Quiero dos billetes')
    await act(async () => answer(MISSED))
    const tryAgain = screen.getByRole('button', { name: 'Try again' })
    expect(tryAgain).toHaveFocus()

    await act(async () => fireEvent.click(tryAgain))

    expect(field()).toHaveFocus()
    expect(field()).toHaveValue('Quiero dos billetes')
    expect(screen.getAllByRole('article')).toHaveLength(1)
  })
})

describe('GuidedChat — a goal to answer', () => {
  it('shows the partner line, the goal, and a box and microphone that work', async () => {
    await renderGuided()

    expect(screen.getByText('¡Buenos días!')).toBeInTheDocument()
    expect(card()).toHaveTextContent(`You want to say${TICKETS.text}`)
    expect(field()).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Start recording' })).toBeEnabled()
  })

  it('offers no suggested responses (G1.5), and keeps the other tools', async () => {
    await renderGuided()

    expect(screen.queryByRole('button', { name: /suggest/i })).not.toBeInTheDocument()
    expect(api.getSuggestions).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Summary' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Translate' })).toBeInTheDocument()
  })

  it('brings the newest line back into view for a new card, and not while the learner types', async () => {
    const scroll = vi.mocked(Element.prototype.scrollIntoView)
    await renderGuided()
    const before = scroll.mock.calls.length

    fireEvent.change(field(), { target: { value: 'Quiero' } })
    expect(scroll).toHaveBeenCalledTimes(before)

    vi.mocked(guided.sendAttempt).mockRejectedValue(new TypeError('Failed to fetch'))
    vi.mocked(guided.readGuided).mockRejectedValue(new TypeError('Failed to fetch'))
    await sendText('Quiero dos')
    expect(scroll.mock.calls.length).toBeGreaterThan(before)
  })

  it('opens and closes the Expression Helper', async () => {
    await renderGuided()

    fireEvent.click(screen.getByRole('button', { name: 'Open expression helper' }))
    fireEvent.click(screen.getByRole('button', { name: 'Close expression helper' }))

    expect(screen.getByRole('button', { name: 'Open expression helper' })).toBeInTheDocument()
  })
})

describe('GuidedChat — each other state', () => {
  it('starts the conversation with everything off', async () => {
    vi.mocked(guided.resumeGuided).mockResolvedValue(guidedState())
    vi.mocked(api.getMessages).mockResolvedValue([])

    await renderGuided()

    expect(card()).toHaveTextContent('Starting the conversation…')
    expectAllOff()
  })

  it('says that it is connecting before anything is known', async () => {
    vi.mocked(guided.resumeGuided).mockImplementation(never)

    await renderGuided()

    expect(screen.getByText('Connecting…')).toBeInTheDocument()
    expectAllOff()
  })

  it('offers Retry when the conversation could not be started', async () => {
    vi.mocked(guided.resumeGuided).mockResolvedValue(guidedState())
    vi.mocked(api.getMessages).mockResolvedValue([])
    vi.mocked(guided.streamPartnerLine).mockRejectedValueOnce(new Error('gone'))
    await renderGuided()
    expect(card()).toHaveTextContent('The conversation could not be started.')
    expectAllOff()

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry' })))

    expect(card()).toHaveTextContent('Starting the conversation…')
  })

  it('marks an accepted message and the card with the same words (FR-055)', async () => {
    await renderGuided()

    await sendText('Quiero dos billetes')

    const message = screen.getByRole('article', { name: 'Your message' })
    expect(within(message).getByText('Got it across')).toBeInTheDocument()
    expect(within(card()).getByText('Got it across')).toBeInTheDocument()
    expectAllOff()
  })

  it('still marks it after reopening, with an empty box and the next goal', async () => {
    vi.mocked(guided.resumeGuided).mockResolvedValue(NEXT_GOAL)
    vi.mocked(api.getMessages).mockResolvedValue([HELLO, SAID, REPLY])

    await renderGuided()

    expect(screen.getAllByText('Got it across')).toHaveLength(1)
    expect(card()).toHaveTextContent(WINDOW.text)
    expect(field()).toHaveValue('')
  })

  it('does not mark a message that was continued as said', async () => {
    const outcomes = { 2: 'continued' as const }
    vi.mocked(guided.resumeGuided).mockResolvedValue({ ...NEXT_GOAL, outcomes })
    vi.mocked(api.getMessages).mockResolvedValue([HELLO, SAID, REPLY])

    await renderGuided()

    expect(screen.queryByText('Got it across')).not.toBeInTheDocument()
  })

  it('keeps the message and offers Retry when the reply fails', async () => {
    vi.mocked(guided.resumeGuided).mockResolvedValue(JOINED_BEFORE)
    vi.mocked(api.getMessages).mockResolvedValue([HELLO, SAID])
    const failure = new guided.LineFailedError('Ollama is not running.')
    vi.mocked(guided.streamPartnerLine).mockRejectedValue(failure)

    await renderGuided()

    expect(card()).toHaveTextContent('Ollama is not running.')
    expect(screen.getByText('Quiero dos billetes')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('says why an attempt was refused, until that is dismissed', async () => {
    const refusal = new guided.RefusedError(409, 'The chat has changed. Check it and send again.')
    vi.mocked(guided.sendAttempt).mockRejectedValue(refusal)
    vi.mocked(guided.readGuided).mockResolvedValue(ANSWERING)
    await renderGuided()

    await sendText('Hola')
    expect(screen.getByRole('alert')).toHaveTextContent(refusal.message)
    expect(field()).toHaveValue('Hola')

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss error' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows no goal in an ended chat (FR-066)', async () => {
    const ended = guidedState({ next_step: 'none', last_message_id: 1 })
    vi.mocked(guided.resumeGuided).mockResolvedValue(ended)

    await renderGuided()

    expect(screen.queryByRole('region', { name: 'Goal' })).not.toBeInTheDocument()
    expectAllOff()
  })

  it('ends the chat at any moment', async () => {
    vi.mocked(guided.sendAttempt).mockImplementation(never)
    vi.mocked(api.completeConversation).mockResolvedValue(CONVERSATION)
    await renderGuided()
    await sendText('Hola')

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'End Chat' })))

    expect(api.completeConversation).toHaveBeenCalledWith(7)
    expect(mockNavigate).toHaveBeenCalledWith('/')
  })
})
