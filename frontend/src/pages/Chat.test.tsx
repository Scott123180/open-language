import type { ReactElement } from 'react'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Link, MemoryRouter, Routes, Route } from 'react-router-dom'
import Chat from './Chat'
import * as api from '../services/api'

vi.mock('../services/api')

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => ({
  ...(await vi.importActual<typeof import('react-router-dom')>('react-router-dom')),
  useNavigate: () => mockNavigate,
}))

const mockStopRecording = vi.fn()
let isRecording = false
vi.mock('../hooks/useRecorder', () => ({
  useRecorder: () => ({
    startRecording: vi.fn(),
    stopRecording: mockStopRecording,
    cancelRecording: vi.fn(),
    isRecording,
    error: null,
  }),
}))

const CONV_ID = 7

const settings = (correction_mode: api.CorrectionMode): api.AppSettings => ({
  llm_provider: 'ollama',
  llm_model: 'llama3.1',
  llm_effort: 'low',
  target_language: 'es',
  native_language: 'en',
  tts_voice: 'es_ES-sharvard-medium',
  suggestion_count: 3,
  whisper_model: 'small',
  correction_mode,
  conversation_level: 'natural',
  updated_at: '2026-08-27T00:00:00Z',
})

const conversation: api.Conversation = {
  id: CONV_ID,
  scenario_id: 'order-coffee',
  scenario_title: 'Ordering Coffee',
  target_language: 'es',
  native_language: 'en',
  target_language_name: 'Spanish',
  native_language_name: 'English',
  status: 'active',
  started_at: '2026-08-27T00:00:00Z',
  ended_at: null,
  llm_model: 'llama3.1',
  custom_prompt: null,
  is_guided: false,
}

const existingMessage: api.Message = {
  id: 10,
  conversation_id: CONV_ID,
  role: 'assistant',
  content: 'Hola, ¿qué desea?',
  input_source: null,
  created_at: '2026-08-27T00:00:00Z',
  tts_audio_path: null,
}

/** The flagged learner turn a resumed Strict pause leaves behind. */
const existingLearnerMessage: api.Message = {
  id: 11,
  conversation_id: CONV_ID,
  role: 'user',
  content: 'yo querer un cafe',
  input_source: 'keyboard',
  created_at: '2026-08-27T00:01:00Z',
  tts_audio_path: null,
}

const correctionNote: api.FeedbackNoteData = {
  id: 1,
  message_id: 11,
  kind: 'correction',
  category: 'verb_conjugation',
  error_fragment: 'yo querer',
  corrected_text: 'yo quiero',
  explanation: '"querer" needs conjugating to "quiero" in the first person.',
  mode: 'strict',
  rank: 0,
  created_at: '2026-08-27T00:00:00Z',
}

const emptyFeedback = (over: Partial<api.ConversationFeedback> = {}): api.ConversationFeedback => ({
  conversation_id: CONV_ID,
  awaiting_retry: false,
  awaiting_clarification: false,
  consecutive_corrected_attempts: 0,
  feedback: [],
  ...over,
})

const transcription = (confidence: number | null): api.TranscriptionResult => ({
  text: 'hola',
  detected_language: 'es',
  confidence,
  is_low_confidence: confidence != null && confidence < 0.55,
})

/** Captures streamChatMessage's callbacks so a test can drive the turn frame by frame. */
interface TurnDriver {
  userSaved: (id: number) => void
  token: (t: string) => void
  done: (messageId: number | null) => void
  feedback: (data: api.FeedbackEventData) => void
  confidenceArg: () => number | undefined
}

const captureTurn = (): TurnDriver => {
  let onUserSaved: ((id: number) => void) | undefined
  let onToken: ((t: string) => void) | undefined
  let onDone: ((d: { message_id: number | null }) => void) | undefined
  let onFeedback: ((d: api.FeedbackEventData) => void) | undefined
  let confidence: number | undefined

  vi.mocked(api.streamChatMessage).mockImplementation(
    async (message, handlers) => {
      onUserSaved = handlers.onUserSaved
      onToken = handlers.onToken
      onDone = handlers.onDone
      onFeedback = handlers.onFeedback
      confidence = message.transcriptionConfidence
    }
  )

  return {
    userSaved: (id) => act(() => onUserSaved?.(id)),
    token: (t) => act(() => onToken?.(t)),
    done: (messageId) => act(() => onDone?.({ message_id: messageId })),
    feedback: (data) => act(() => onFeedback?.(data)),
    confidenceArg: () => confidence,
  }
}

/** Captures streamChatOpen's callbacks so a test can drive the opening line. */
const captureOpening = () => {
  let onToken: ((t: string) => void) | undefined
  let onDone: ((d: { message_id: number }) => void) | undefined
  let onError: ((e: string) => void) | undefined

  vi.mocked(api.streamChatOpen).mockImplementation(async (_id, token, done, error) => {
    onToken = token
    onDone = done as (d: { message_id: number }) => void
    onError = error
  })

  return {
    token: (t: string) => act(() => onToken?.(t)),
    done: (messageId: number) => act(() => onDone?.({ message_id: messageId })),
    error: (message: string) => act(() => onError?.(message)),
  }
}

const conversationLevels: api.ConversationLevelOption[] = [
  { level_id: 'beginner', label: 'Beginner', cefr_label: 'A1', description: 'Very short.' },
  { level_id: 'elementary', label: 'Elementary', cefr_label: 'A2', description: 'Short.' },
  { level_id: 'intermediate', label: 'Intermediate', cefr_label: 'B1', description: 'Clear.' },
  { level_id: 'natural', label: 'Natural', cefr_label: 'No limit', description: 'Native.' },
]

const GERMAN_VOICE_MISSING = "The German voice isn't installed, so German can't be read aloud."

const practiceLanguages = (isGermanInstalled: boolean): api.PracticeLanguageOption[] => [
  {
    language_id: 'es',
    display_name: 'Spanish',
    is_default: true,
    default_voice: 'es_ES-davefx-medium',
    selected_voice: 'es_ES-davefx-medium',
    is_voice_installed: true,
    voice_unavailable_message: null,
  },
  {
    language_id: 'de',
    display_name: 'German',
    is_default: false,
    default_voice: 'de_DE-thorsten-medium',
    selected_voice: 'de_DE-thorsten-medium',
    is_voice_installed: isGermanInstalled,
    voice_unavailable_message: isGermanInstalled ? null : GERMAN_VOICE_MISSING,
  },
]

const germanConversation: api.Conversation = {
  ...conversation,
  target_language: 'de',
  target_language_name: 'German',
}

const chatScreen = () => (
  <MemoryRouter initialEntries={[`/chat/${CONV_ID}`]}>
    <Routes>
      <Route path="/chat/:conversationId" element={<Chat />} />
    </Routes>
  </MemoryRouter>
)

const renderChat = () => render(chatScreen())

/** Renders a resumed conversation and waits for the composer: while recording, it has no box. */
const renderResumed = async () => {
  const view = renderChat()
  await screen.findByLabelText('Send message')
  return view
}

const sendText = (text: string) => {
  fireEvent.change(screen.getByLabelText('Type a message'), { target: { value: text } })
  fireEvent.click(screen.getByLabelText('Send message'))
}

const composer = () => screen.getByLabelText('Type a message')

/**
 * useAudio drives a detached `new Audio()` and AudioPlayer renders null, so there
 * is no <audio> node to inspect. Record what actually reaches playback instead.
 */
const playedSources: string[] = []

// jsdom implements none of these, and Chat reaches all three on a normal turn.
function stubMediaElements() {
  Element.prototype.scrollIntoView = vi.fn()
  HTMLMediaElement.prototype.pause = vi.fn()
  HTMLMediaElement.prototype.play = vi.fn(function (this: HTMLMediaElement) {
    playedSources.push(this.src)
    return Promise.resolve()
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  playedSources.length = 0
  stubMediaElements()
  isRecording = false
  vi.mocked(api.getSettings).mockResolvedValue(settings('off'))
  vi.mocked(api.getConversationLevels).mockResolvedValue(conversationLevels)
  vi.mocked(api.getConversation).mockResolvedValue(conversation)
  vi.mocked(api.getMessages).mockResolvedValue([existingMessage])
  vi.mocked(api.getConversationFeedback).mockResolvedValue(emptyFeedback())
  vi.mocked(api.streamChatOpen).mockResolvedValue(undefined)
  vi.mocked(api.streamChatMessage).mockResolvedValue(undefined)
  vi.mocked(api.transcribeAudio).mockResolvedValue(transcription(0.9))
  vi.mocked(api.getPracticeLanguages).mockResolvedValue(practiceLanguages(true))
  mockStopRecording.mockResolvedValue(new Blob(['audio']))
})

describe('Chat — resume on mount (T041, FR-022, FR-029)', () => {
  it('restores an existing transcript without re-opening the conversation', async () => {
    await renderResumed()

    expect(await screen.findByText('Hola, ¿qué desea?')).toBeInTheDocument()
    expect(api.streamChatOpen).not.toHaveBeenCalled()
  })

  it('streams the opening line only when the conversation has no messages', async () => {
    vi.mocked(api.getMessages).mockResolvedValue([])

    renderChat()

    await waitFor(() => expect(api.streamChatOpen).toHaveBeenCalledOnce())
  })

  it('restores corrections received in an earlier session', async () => {
    vi.mocked(api.getMessages).mockResolvedValue([existingMessage, existingLearnerMessage])
    vi.mocked(api.getConversationFeedback).mockResolvedValue(
      emptyFeedback({ feedback: [correctionNote] })
    )

    await renderResumed()

    expect(await screen.findByText('yo quiero')).toBeInTheDocument()
    expect(screen.getByRole('note', { name: 'Learning feedback' })).toBeInTheDocument()
  })

  it('reopens into retry mode when a Strict pause was left open', async () => {
    vi.mocked(api.getConversationFeedback).mockResolvedValue(
      emptyFeedback({ awaiting_retry: true, feedback: [correctionNote] })
    )

    await renderResumed()

    await waitFor(() => expect(composer()).toHaveAttribute('placeholder', 'Try again…'))
  })

  it('still shows the transcript when the feedback fetch fails', async () => {
    vi.mocked(api.getConversationFeedback).mockRejectedValue(new Error('offline'))

    await renderResumed()

    expect(await screen.findByText('Hola, ¿qué desea?')).toBeInTheDocument()
  })
})

describe('Chat — turn status (T043, SC-002, SC-004)', () => {
  it('shows the checking indicator and no reply bubble while a corrected turn evaluates', async () => {
    vi.mocked(api.getSettings).mockResolvedValue(settings('strict'))
    const turn = captureTurn()
    await renderResumed()

    sendText('yo querer un cafe')
    turn.userSaved(11)

    expect(await screen.findByText('Checking your sentence…')).toBeInTheDocument()
    // The reply bubble is deferred to the first token: only the opening line
    // and the learner's own message exist so far (R11).
    expect(screen.getAllByRole('article')).toHaveLength(2)
  })

  it('clears the indicator and opens the reply bubble on the first token', async () => {
    vi.mocked(api.getSettings).mockResolvedValue(settings('gentle'))
    const turn = captureTurn()
    await renderResumed()

    sendText('yo querer un cafe')
    turn.userSaved(11)
    await screen.findByText('Checking your sentence…')

    turn.token('Claro,')

    await waitFor(() =>
      expect(screen.queryByText('Checking your sentence…')).not.toBeInTheDocument()
    )
    expect(screen.getByText('Claro,')).toBeInTheDocument()
    expect(screen.getAllByRole('article')).toHaveLength(3)
  })

  it('renders no indicator in Off mode, keeping the send-time placeholder', async () => {
    const turn = captureTurn()
    await renderResumed()

    sendText('un cafe por favor')
    turn.userSaved(11)

    expect(screen.queryByText('Checking your sentence…')).not.toBeInTheDocument()
    // Off keeps today's behaviour: the assistant bubble exists before any token.
    expect(screen.getAllByRole('article')).toHaveLength(3)
  })
})

describe('Chat — feedback frame and retry composer (T055)', () => {
  it('attaches a correction to the learner message it belongs to', async () => {
    vi.mocked(api.getSettings).mockResolvedValue(settings('strict'))
    const turn = captureTurn()
    await renderResumed()

    sendText('yo querer un cafe')
    turn.userSaved(11)
    turn.feedback({ message_id: 11, awaiting_retry: true, notes: [correctionNote] })

    expect(await screen.findByText('yo quiero')).toBeInTheDocument()
    expect(screen.getByRole('note', { name: 'Learning feedback' })).toBeInTheDocument()
  })

  it('switches the composer to retry mode when the turn is flagged', async () => {
    vi.mocked(api.getSettings).mockResolvedValue(settings('strict'))
    const turn = captureTurn()
    await renderResumed()

    sendText('yo querer un cafe')
    turn.userSaved(11)
    turn.feedback({ message_id: 11, awaiting_retry: true, notes: [correctionNote] })

    await waitFor(() => expect(composer()).toHaveAttribute('placeholder', 'Try again…'))
  })

  it('leaves the composer alone when feedback carries no pause', async () => {
    vi.mocked(api.getSettings).mockResolvedValue(settings('gentle'))
    const turn = captureTurn()
    await renderResumed()

    sendText('yo querer un cafe')
    turn.userSaved(11)
    turn.feedback({ message_id: 11, awaiting_retry: false, notes: [] })

    expect(composer()).toHaveAttribute('placeholder', 'Type a message…')
  })

  it('creates no reply bubble when a flagged turn finishes with a null message id', async () => {
    vi.mocked(api.getSettings).mockResolvedValue(settings('strict'))
    const turn = captureTurn()
    await renderResumed()

    sendText('yo querer un cafe')
    turn.userSaved(11)
    turn.feedback({ message_id: 11, awaiting_retry: true, notes: [correctionNote] })
    turn.done(null)

    // FR-016 / FR-020 / SC-005: no assistant row means nothing is ever voiced.
    await waitFor(() => expect(composer()).not.toBeDisabled())
    expect(screen.getAllByRole('article')).toHaveLength(2)
    expect(playedSources).toHaveLength(0)
  })
})

describe('Chat — opening a fresh conversation', () => {
  beforeEach(() => {
    vi.mocked(api.getMessages).mockResolvedValue([])
  })

  it('streams the opening line and then enables the composer', async () => {
    const opening = captureOpening()
    renderChat()
    await waitFor(() => expect(api.streamChatOpen).toHaveBeenCalledOnce())

    opening.token('Buenos días.')
    opening.done(10)

    expect(await screen.findByText('Buenos días.')).toBeInTheDocument()
    expect(await screen.findByLabelText('Type a message')).not.toBeDisabled()
  })

  it('surfaces a failure to open without leaving the composer locked', async () => {
    const opening = captureOpening()
    renderChat()
    await waitFor(() => expect(api.streamChatOpen).toHaveBeenCalledOnce())

    opening.error('Ollama unreachable')

    expect(await screen.findByText(/Ollama unreachable/)).toBeInTheDocument()
    expect(await screen.findByLabelText('Type a message')).not.toBeDisabled()
  })
})

describe('Chat — completing an ordinary reply (FR-021)', () => {
  it('finalizes the reply bubble and voices it', async () => {
    const turn = captureTurn()
    await renderResumed()

    sendText('un cafe por favor')
    turn.userSaved(11)
    turn.token('Claro, ')
    turn.token('aquí tiene.')
    turn.done(12)

    expect(await screen.findByText('Claro, aquí tiene.')).toBeInTheDocument()
    // A Gentle recast rides along with the character's speech and is voiced.
    await waitFor(() => expect(playedSources).toHaveLength(1))
    expect(playedSources[0]).toContain('/api/audio/tts/12')
  })

  it('re-enables the composer when the turn errors', async () => {
    let onError: ((e: string) => void) | undefined
    vi.mocked(api.streamChatMessage).mockImplementation(
      async (_message, handlers) => {
        onError = handlers.onError
      }
    )
    await renderResumed()

    sendText('un cafe por favor')
    act(() => onError?.('stream broke'))

    expect(await screen.findByText(/stream broke/)).toBeInTheDocument()
    expect(composer()).not.toBeDisabled()
  })
})

describe('Chat — transcription confidence forwarding (T082, FR-010)', () => {
  // Speech that is sent without review keeps these rules (012 FR-008).
  beforeEach(() => {
    vi.mocked(api.getSettings).mockResolvedValue({
      ...settings('off'),
      review_before_sending: false,
    })
  })

  const stopRecordingAndWait = async () => {
    fireEvent.click(screen.getByLabelText('Stop recording'))
    await waitFor(() => expect(api.streamChatMessage).toHaveBeenCalled())
  }

  it('forwards a zero confidence rather than dropping it as falsy', async () => {
    isRecording = true
    vi.mocked(api.transcribeAudio).mockResolvedValue(transcription(0.0))
    const turn = captureTurn()
    await renderResumed()

    await stopRecordingAndWait()

    expect(turn.confidenceArg()).toBe(0.0)
  })

  it('forwards an ordinary confidence value', async () => {
    isRecording = true
    vi.mocked(api.transcribeAudio).mockResolvedValue(transcription(0.82))
    const turn = captureTurn()
    await renderResumed()

    await stopRecordingAndWait()

    expect(turn.confidenceArg()).toBe(0.82)
  })

  it('sends no confidence when transcription reports none', async () => {
    isRecording = true
    vi.mocked(api.transcribeAudio).mockResolvedValue(transcription(null))
    const turn = captureTurn()
    await renderResumed()

    await stopRecordingAndWait()

    expect(turn.confidenceArg()).toBeUndefined()
  })

  it('sends no confidence for a typed message', async () => {
    const turn = captureTurn()
    await renderResumed()

    sendText('un cafe por favor')

    await waitFor(() => expect(api.streamChatMessage).toHaveBeenCalled())
    expect(turn.confidenceArg()).toBeUndefined()
  })

  it('asks the learner to retry when nothing could be transcribed', async () => {
    isRecording = true
    vi.mocked(api.transcribeAudio).mockResolvedValue({ ...transcription(0.9), text: '   ' })
    await renderResumed()

    fireEvent.click(screen.getByLabelText('Stop recording'))

    expect(await screen.findByText(/Could not understand audio/)).toBeInTheDocument()
    expect(api.streamChatMessage).not.toHaveBeenCalled()
  })

  it('surfaces a transcription failure instead of sending an empty turn', async () => {
    isRecording = true
    vi.mocked(api.transcribeAudio).mockRejectedValue(new Error('whisper crashed'))
    await renderResumed()

    fireEvent.click(screen.getByLabelText('Stop recording'))

    expect(await screen.findByText(/whisper crashed/)).toBeInTheDocument()
    expect(api.streamChatMessage).not.toHaveBeenCalled()
  })
})

describe('Chat — review before sending (012 US1)', () => {
  /** Hands the test the callbacks of the message that is being sent. */
  const captureHandlers = () => {
    let handlers: api.ChatMessageHandlers | undefined
    vi.mocked(api.streamChatMessage).mockImplementation(async (_message, given) => {
      handlers = given
    })
    return {
      userSaved: (id: number) => act(() => handlers?.onUserSaved(id)),
      error: (message: string) => act(() => handlers?.onError(message)),
    }
  }

  const recordWords = async (view: { rerender: (ui: ReactElement) => void }) => {
    isRecording = true
    view.rerender(chatScreen())
    // The recorder stops before its words are transcribed.
    mockStopRecording.mockImplementation(async () => {
      isRecording = false
      return new Blob(['audio'])
    })
    fireEvent.click(screen.getByLabelText('Stop recording'))
  }

  it('puts the heard words in the box with focus, says so, and sends nothing', async () => {
    const view = await renderResumed()

    await recordWords(view)

    expect(await screen.findByText('Your words are in the message box.')).toBeInTheDocument()
    expect(composer()).toHaveValue('hola')
    expect(composer()).toHaveFocus()
    expect(api.streamChatMessage).not.toHaveBeenCalled()
  })

  it('empties the box when the message is saved', async () => {
    const turn = captureHandlers()
    await renderResumed()
    sendText('un cafe por favor')
    expect(composer()).toHaveValue('un cafe por favor')

    turn.userSaved(11)

    expect(composer()).toHaveValue('')
  })

  it('keeps the text when the message is refused, and lets the learner send it again', async () => {
    const turn = captureHandlers()
    await renderResumed()
    sendText('un cafe por favor')

    turn.error('The connection was lost. Your words are still in the message box.')

    expect(screen.getByRole('alert')).toHaveTextContent('Your words are still in the message box.')
    expect(composer()).toHaveValue('un cafe por favor')
    expect(composer()).toBeEnabled()

    fireEvent.click(screen.getByLabelText('Send message'))
    expect(api.streamChatMessage).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('sends nothing more once End Chat is pressed, though the words arrive later', async () => {
    vi.mocked(api.getSettings).mockResolvedValue({
      ...settings('off'),
      review_before_sending: false,
    })
    let finish: (result: api.TranscriptionResult) => void = () => {}
    vi.mocked(api.transcribeAudio).mockReturnValue(new Promise((resolve) => (finish = resolve)))
    vi.mocked(api.completeConversation).mockReturnValue(new Promise(() => {}))
    const view = await renderResumed()
    await recordWords(view)
    await waitFor(() => expect(api.transcribeAudio).toHaveBeenCalled())

    fireEvent.click(screen.getByRole('button', { name: /end chat/i }))
    await act(async () => finish(transcription(0.9)))

    expect(api.streamChatMessage).not.toHaveBeenCalled()
  })

  it('does not put a saved message back when only its reply failed', async () => {
    const turn = captureHandlers()
    await renderResumed()
    sendText('un cafe por favor')
    turn.userSaved(11)

    turn.error('stream broke')

    expect(composer()).toHaveValue('')
  })
})

describe('Chat — header, composer and audio controls', () => {
  it('goes home from the back button', async () => {
    await renderResumed()

    fireEvent.click(screen.getByLabelText('Back to Home'))

    expect(mockNavigate).toHaveBeenCalledWith('/')
  })

  it('highlights the back button on hover and restores it on leave', async () => {
    await renderResumed()
    const back = screen.getByLabelText('Back to Home')

    fireEvent.mouseEnter(back)
    expect(back.style.background).toBe('var(--color-bg)')

    fireEvent.mouseLeave(back)
    expect(back.style.background).toBe('none')
  })

  it('completes the conversation and goes home when the chat is ended', async () => {
    vi.mocked(api.completeConversation).mockResolvedValue(conversation)
    await renderResumed()

    fireEvent.click(screen.getByRole('button', { name: 'End Chat' }))

    await waitFor(() => expect(api.completeConversation).toHaveBeenCalledWith(CONV_ID))
    expect(mockNavigate).toHaveBeenCalledWith('/')
  })

  it('still goes home when completing the conversation fails', async () => {
    vi.mocked(api.completeConversation).mockRejectedValue(new Error('offline'))
    await renderResumed()

    fireEvent.click(screen.getByRole('button', { name: 'End Chat' }))

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/'))
  })

  it('sends on Enter and ignores Shift+Enter', async () => {
    const turn = captureTurn()
    await renderResumed()
    const input = composer()

    fireEvent.change(input, { target: { value: 'hola' } })
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    expect(api.streamChatMessage).not.toHaveBeenCalled()

    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(api.streamChatMessage).toHaveBeenCalled())
    expect(turn.confidenceArg()).toBeUndefined()
  })

  it('ignores an Enter press on an empty composer', async () => {
    await renderResumed()

    fireEvent.keyDown(composer(), { key: 'Enter' })

    expect(api.streamChatMessage).not.toHaveBeenCalled()
  })

  it('toggles the expression helper open and shut', async () => {
    await renderResumed()

    fireEvent.click(screen.getByLabelText('Open expression helper'))
    expect(screen.getByLabelText('Close expression helper')).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Close expression helper'))
    expect(screen.getByLabelText('Open expression helper')).toBeInTheDocument()
  })

  it('replays a reply at normal speed', async () => {
    await renderResumed()
    await screen.findByText('Hola, ¿qué desea?')

    fireEvent.click(screen.getByLabelText('Replay'))

    await waitFor(() => expect(playedSources[playedSources.length - 1]).toContain('/api/audio/tts/10'))
  })

  it('replays a reply at slower speed', async () => {
    await renderResumed()
    await screen.findByText('Hola, ¿qué desea?')

    fireEvent.click(screen.getByLabelText('Play slower'))

    await waitFor(() => expect(playedSources[playedSources.length - 1]).toContain('/api/audio/tts/10'))
  })

  it('starts recording from the record button', async () => {
    await renderResumed()

    fireEvent.click(screen.getByLabelText('Start recording'))

    expect(screen.getByLabelText('Start recording')).toBeInTheDocument()
  })

  it('dismisses a turn error banner', async () => {
    let onError: ((e: string) => void) | undefined
    vi.mocked(api.streamChatMessage).mockImplementation(
      async (_message, handlers) => {
        onError = handlers.onError
      }
    )
    await renderResumed()
    sendText('hola')
    act(() => onError?.('stream broke'))
    await screen.findByText(/stream broke/)

    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }))

    await waitFor(() => expect(screen.queryByText(/stream broke/)).not.toBeInTheDocument())
  })
})

describe('Chat — conversation level control (005 US2)', () => {
  it('shows the Level control in the header with the stored level', async () => {
    vi.mocked(api.getSettings).mockResolvedValue({
      ...settings('off'),
      conversation_level: 'elementary',
    })
    await renderResumed()

    // The header sits inside <main>, so it is not a banner landmark; find it by element.
    const header = document.querySelector('header') as HTMLElement
    const level = await within(header).findByRole('combobox', { name: 'Level' })
    await waitFor(() => expect(level).toHaveTextContent(/^Elementary/))
  })

  it('keeps the primary styling on Send, not on the Level control', async () => {
    await renderResumed()
    const level = await screen.findByRole('combobox', { name: 'Level' })

    fireEvent.change(composer(), { target: { value: 'Hola' } })

    expect(screen.getByLabelText('Send message').style.background).toBe('var(--color-primary)')
    expect(level.style.background).not.toBe('var(--color-primary)')
    expect(level.style.backgroundColor).not.toBe('var(--color-primary)')
  })
})

describe('Chat — the conversation keeps its own language (006 US1)', () => {
  beforeEach(() => {
    vi.mocked(api.getConversation).mockResolvedValue(germanConversation)
  })

  it('transcribes a German conversation in German while Spanish is selected', async () => {
    isRecording = true
    await renderResumed()
    await screen.findByText('German')

    fireEvent.click(screen.getByLabelText('Stop recording'))

    await waitFor(() => expect(api.transcribeAudio).toHaveBeenCalled())
    expect(vi.mocked(api.transcribeAudio).mock.calls[0][1]).toBe('de')
  })

  it('shows the conversation language in the header', async () => {
    await renderResumed()

    const header = screen.getByRole('banner')
    expect(await within(header).findByText('German')).toBeInTheDocument()
  })

  it('with the German voice missing, says so and plays nothing', async () => {
    vi.mocked(api.getPracticeLanguages).mockResolvedValue(practiceLanguages(false))
    const turn = captureTurn()
    await renderResumed()

    expect(await screen.findByRole('status')).toHaveTextContent(GERMAN_VOICE_MISSING)
    sendText('Guten Tag')
    turn.userSaved(11)
    turn.token('Hallo!')
    turn.done(12)
    await screen.findByText('Hallo!')

    expect(playedSources).toHaveLength(0)
  })
})

describe('Chat — conversation summary (007 US6)', () => {
  it('offers a Summary button at the top of the conversation', async () => {
    await renderResumed()

    expect(screen.getByRole('button', { name: 'Summary' })).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('Chat — learning-tool results stay with their message (012 ui-state §2)', () => {
  const OTHER_CONV_ID = 8
  const otherMessage: api.Message = {
    ...existingMessage,
    id: 20,
    conversation_id: OTHER_CONV_ID,
    content: 'Buenas tardes.',
  }

  const renderChatWithLinkToAnother = () =>
    render(
      <MemoryRouter initialEntries={[`/chat/${CONV_ID}`]}>
        <Link to={`/chat/${OTHER_CONV_ID}`}>Another chat</Link>
        <Routes>
          <Route path="/chat/:conversationId" element={<Chat />} />
        </Routes>
      </MemoryRouter>
    )

  it('does not show a translation on another message that takes the same place in the list', async () => {
    vi.mocked(api.getMessages).mockImplementation(async (id) =>
      id === OTHER_CONV_ID ? [otherMessage] : [existingMessage]
    )
    vi.mocked(api.translateMessage).mockResolvedValue({ result: 'Hello, what?', cached: false })
    renderChatWithLinkToAnother()
    fireEvent.click(await screen.findByLabelText('Translate'))
    await screen.findByText('Hello, what?')

    fireEvent.click(screen.getByText('Another chat'))
    await screen.findByText('Buenas tardes.')

    expect(screen.queryByText('Hello, what?')).not.toBeInTheDocument()
  })

  it('keeps a translation on its message while newer messages arrive', async () => {
    vi.mocked(api.translateMessage).mockResolvedValue({ result: 'Hello, what?', cached: false })
    const turn = captureTurn()
    await renderResumed()
    fireEvent.click(await screen.findByLabelText('Translate'))
    await screen.findByText('Hello, what?')

    sendText('un cafe por favor')
    turn.userSaved(11)
    turn.token('Claro.')
    turn.done(12)

    const [first, ...newer] = await screen.findAllByRole('article')
    expect(within(first).getByText('Hello, what?')).toBeInTheDocument()
    expect(newer).toHaveLength(2)
  })
})

describe('Chat — a failed reply leaves no empty bubble (012 T013)', () => {
  /** Lets a test save the learner's message, stream part of a reply, and then fail it. */
  const captureFailingTurn = () => {
    let onUserSaved: ((id: number) => void) | undefined
    let onToken: ((t: string) => void) | undefined
    let onError: ((e: string) => void) | undefined
    vi.mocked(api.streamChatMessage).mockImplementation(
      async (_message, handlers) => {
        onUserSaved = handlers.onUserSaved
        onToken = handlers.onToken
        onError = handlers.onError
      }
    )
    return {
      userSaved: (id: number) => act(() => onUserSaved?.(id)),
      token: (t: string) => act(() => onToken?.(t)),
      error: (message: string) => act(() => onError?.(message)),
    }
  }

  it('removes the waiting partner bubble and keeps what the learner said', async () => {
    const turn = captureFailingTurn()
    await renderResumed()

    sendText('un cafe por favor')
    turn.userSaved(11)
    turn.error('stream broke')

    expect(await screen.findByText(/stream broke/)).toBeInTheDocument()
    expect(screen.getAllByLabelText('AI response')).toHaveLength(1)
    expect(screen.getByText('un cafe por favor')).toBeInTheDocument()
  })

  it('keeps a partner bubble that already has words', async () => {
    const turn = captureFailingTurn()
    await renderResumed()

    sendText('un cafe por favor')
    turn.userSaved(11)
    turn.token('Claro,')
    turn.error('stream broke')

    expect(await screen.findByText(/stream broke/)).toBeInTheDocument()
    expect(screen.getByText('Claro,')).toBeInTheDocument()
  })

  it('removes the empty bubble when the opening line fails', async () => {
    vi.mocked(api.getMessages).mockResolvedValue([])
    const opening = captureOpening()
    renderChat()
    await waitFor(() => expect(api.streamChatOpen).toHaveBeenCalledOnce())

    opening.error('Ollama unreachable')

    expect(await screen.findByText(/Ollama unreachable/)).toBeInTheDocument()
    expect(screen.queryByLabelText('AI response')).not.toBeInTheDocument()
  })
})

describe('Chat — redo (012 US2)', () => {
  const line = (id: number, role: 'user' | 'assistant', content: string): api.Message => ({
    ...existingMessage,
    id,
    role,
    content,
  })
  const SAVED = [
    line(6, 'assistant', 'Hola.'),
    line(7, 'user', 'Buenos dias.'),
    line(8, 'user', 'dos billones'),
    line(9, 'assistant', 'No hay tantos trenes.'),
  ]
  const REWRITTEN = [...SAVED.slice(0, 2), line(20, 'user', 'dos billetes')]
  const LOST = 'The connection was lost. Your words are still in the message box.'

  /** The handlers of the message that is being sent, and the request itself. */
  const captureRedo = () => {
    const handlers = () => vi.mocked(api.streamChatMessage).mock.lastCall![1]
    return {
      sent: () => vi.mocked(api.streamChatMessage).mock.lastCall![0],
      saved: (id: number) => act(() => handlers().onUserSaved(id)),
      token: (token: string) => act(() => handlers().onToken(token)),
      feedback: (data: api.FeedbackEventData) => act(() => handlers().onFeedback?.(data)),
      done: (id: number | null, over = {}) =>
        act(async () => handlers().onDone({ message_id: id, ...over })),
      error: (message: string) => act(async () => handlers().onError(message)),
      unconfirmed: () => act(async () => handlers().onUnconfirmed?.()),
    }
  }

  const redoButton = () => screen.queryByRole('button', { name: 'Redo' })
  const dimmed = () => document.querySelectorAll('.motion-dim')
  const finishFold = () =>
    document.querySelectorAll('.motion-fold').forEach((entry) => fireEvent.animationEnd(entry))

  const renderWithExchange = async () => {
    await renderResumed()
    await screen.findByRole('button', { name: 'Redo' })
    return captureRedo()
  }

  const openRedo = async () => {
    const turn = await renderWithExchange()
    fireEvent.click(redoButton()!)
    return turn
  }

  const sendNewVersion = async () => {
    const turn = await openRedo()
    sendText('dos billetes')
    return turn
  }

  beforeEach(() => {
    vi.mocked(api.getMessages).mockResolvedValue(SAVED)
  })

  it('offers Redo on the latest message only', async () => {
    await renderWithExchange()

    expect(screen.getAllByRole('button', { name: 'Redo' })).toHaveLength(1)
    const [, , latest] = screen.getAllByRole('article')
    expect(within(latest).getByRole('button', { name: 'Redo' })).toBeInTheDocument()
  })

  it('does not offer it in a chat that has ended', async () => {
    vi.mocked(api.getConversation).mockResolvedValue({ ...conversation, status: 'completed' })
    await renderResumed()
    await screen.findByText('dos billones')

    expect(redoButton()).not.toBeInTheDocument()
  })

  it('does not offer it once End Chat is pressed', async () => {
    vi.mocked(api.completeConversation).mockReturnValue(new Promise(() => {}))
    await renderWithExchange()

    fireEvent.click(screen.getByRole('button', { name: /end chat/i }))

    expect(redoButton()).not.toBeInTheDocument()
  })

  it('dims the message and its reply, and returns the text', async () => {
    await openRedo()

    expect(dimmed()).toHaveLength(2)
    expect(composer()).toHaveValue('dos billones')
    expect(composer()).toHaveFocus()
    expect(redoButton()).not.toBeInTheDocument()
  })

  it('restores everything on Cancel, with focus on Redo', async () => {
    vi.mocked(api.translateMessage).mockResolvedValue({ result: 'Two trillion', cached: false })
    await renderWithExchange()
    fireEvent.click(screen.getAllByLabelText('Translate').slice(-1)[0])
    await screen.findByText('Two trillion')
    fireEvent.click(redoButton()!)

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(dimmed()).toHaveLength(0)
    expect(screen.getByText('Two trillion')).toBeInTheDocument()
    expect(composer()).toHaveValue('')
    expect(redoButton()).toHaveFocus()
    expect(api.streamChatMessage).not.toHaveBeenCalled()
  })

  it('replaces the exchange once the new version is saved, and streams the reply', async () => {
    const turn = await sendNewVersion()
    expect(turn.sent()).toMatchObject({ content: 'dos billetes', replacesMessageId: 8 })
    expect(dimmed()).toHaveLength(2)

    turn.saved(20)
    finishFold()
    turn.token('Muy bien.')
    await turn.done(21)

    expect(screen.queryByText('dos billones')).not.toBeInTheDocument()
    expect(screen.queryByText('No hay tantos trenes.')).not.toBeInTheDocument()
    expect(screen.getByText('Buenos dias.')).toBeInTheDocument()
    expect(screen.getByText('Muy bien.')).toBeInTheDocument()
    const latest = screen.getByText('dos billetes').closest('article')!
    expect(within(latest).getByRole('button', { name: 'Redo' })).toBeInTheDocument()
    expect(composer()).toHaveValue('')
  })

  it('stops the withdrawn reply when it is being read aloud', async () => {
    const turn = await sendNewVersion()
    const pause = vi.mocked(HTMLMediaElement.prototype.pause)
    fireEvent.click(screen.getAllByLabelText('Replay').slice(-1)[0])
    await waitFor(() => expect(playedSources.join()).toContain('/api/audio/tts/9'))
    pause.mockClear()

    turn.saved(20)

    expect(pause).toHaveBeenCalled()
  })

  it('keeps the old exchange and the text when the server refuses', async () => {
    const turn = await sendNewVersion()

    await turn.error('A reply is still on its way. Wait for it to finish.')

    expect(screen.getByRole('alert')).toHaveTextContent('A reply is still on its way.')
    expect(dimmed()).toHaveLength(2)
    expect(composer()).toHaveValue('dos billetes')
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
  })

  it('loads the transcript when the message is no longer the latest', async () => {
    const turn = await sendNewVersion()
    vi.mocked(api.getMessages).mockResolvedValue([...REWRITTEN.slice(0, 2), line(15, 'user', 'tres')])

    await turn.error('Only your latest message can be redone.')

    expect(await screen.findByText('tres')).toBeInTheDocument()
    expect(screen.queryByText('dos billones')).not.toBeInTheDocument()
    expect(composer()).toHaveValue('dos billetes')
    sendText('dos billetes, por favor')
    expect(turn.sent()).toMatchObject({ replacesMessageId: 15 })
  })

  it('removes the part of a reply that failed, and offers Redo on the new message', async () => {
    const turn = await sendNewVersion()
    turn.saved(20)
    finishFold()
    turn.token('Muy')

    await turn.error('The AI is not responding.')

    expect(screen.queryByText('Muy')).not.toBeInTheDocument()
    expect(screen.queryByText('dos billones')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('The AI is not responding.')
    const latest = screen.getByText('dos billetes').closest('article')!
    expect(within(latest).getByRole('button', { name: 'Redo' })).toBeInTheDocument()
  })

  it('removes a reply that came too late, and shows the saved conversation', async () => {
    const turn = await sendNewVersion()
    turn.saved(20)
    finishFold()
    turn.token('Muy bien.')
    playedSources.length = 0
    vi.mocked(api.getMessages).mockResolvedValue([...SAVED.slice(0, 2), line(30, 'user', 'cuatro')])

    await turn.done(null, { is_superseded: true })

    expect(await screen.findByText('cuatro')).toBeInTheDocument()
    expect(screen.queryByText('Muy bien.')).not.toBeInTheDocument()
    expect(playedSources).toEqual([])
  })

  describe('with Strict corrections', () => {
    beforeEach(() => {
      vi.mocked(api.getSettings).mockResolvedValue(settings('strict'))
      vi.mocked(api.getConversationFeedback).mockResolvedValue(
        emptyFeedback({ awaiting_retry: true, feedback: [{ ...correctionNote, message_id: 8 }] })
      )
    })

    it('removes the old notes, and asks again when the new version needs it', async () => {
      const turn = await sendNewVersion()
      expect(await screen.findByText('yo quiero')).toBeInTheDocument()

      turn.saved(20)
      finishFold()
      expect(screen.queryByText('yo quiero')).not.toBeInTheDocument()
      expect(composer()).toHaveAttribute('placeholder', 'Type a message…')
      turn.feedback({ message_id: 20, awaiting_retry: true, notes: [correctionNote] })
      await turn.done(null)

      expect(composer()).toHaveAttribute('placeholder', 'Try again…')
      expect(redoButton()).toBeInTheDocument()
    })

    it('still waits for another try when a message is refused', async () => {
      const turn = await renderWithExchange()
      await waitFor(() => expect(composer()).toHaveAttribute('placeholder', 'Try again…'))
      sendText('yo quiero')

      await turn.error('A reply is still on its way. Wait for it to finish.')

      expect(composer()).toHaveAttribute('placeholder', 'Try again…')
    })
  })

  describe('when the connection is lost before the message is confirmed', () => {
    it('shows the new version when it was saved', async () => {
      const turn = await sendNewVersion()
      vi.mocked(api.getMessages).mockResolvedValue(REWRITTEN)

      await turn.unconfirmed()

      expect(screen.queryByText('dos billones')).not.toBeInTheDocument()
      expect(screen.getByText('dos billetes')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
      expect(screen.getByRole('alert')).toHaveTextContent(/The connection was lost\.(?! Your)/)
      expect(redoButton()).toBeInTheDocument()
    })

    it('says nothing about the connection when the reply was saved too', async () => {
      const turn = await sendNewVersion()
      vi.mocked(api.getMessages).mockResolvedValue([
        ...REWRITTEN,
        line(21, 'assistant', 'Muy bien.'),
      ])

      await turn.unconfirmed()

      expect(screen.getByText('Muy bien.')).toBeInTheDocument()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('does not take a newer message for the new version while the old one is there', async () => {
      const turn = await sendNewVersion()
      vi.mocked(api.getMessages).mockResolvedValue([...SAVED, line(10, 'user', 'otra cosa')])

      await turn.unconfirmed()

      expect(screen.getByRole('alert')).toHaveTextContent('Your new version was not sent.')
      expect(screen.getByText('otra cosa')).toBeInTheDocument()
      expect(composer()).toHaveValue('dos billetes')
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
      sendText('dos billetes, por favor')
      expect(turn.sent()).toMatchObject({ replacesMessageId: 10 })
    })

    describe('and the learner cancels before there is an answer', () => {
      const cancelUnknown = async (answer: () => Promise<api.Message[]>) => {
        await renderWithExchange()
        const turn = captureRedo()
        sendTextLater('Hola,')
        fireEvent.click(redoButton()!)
        sendText('dos billetes')
        vi.mocked(api.getMessages).mockRejectedValueOnce(new Error('offline'))
        await turn.unconfirmed()
        vi.mocked(api.getMessages).mockImplementation(answer)
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' })))
      }
      const sendTextLater = (text: string) =>
        fireEvent.change(composer(), { target: { value: text } })

      it('shows the new version when it was saved, and drops the text set aside', async () => {
        await cancelUnknown(async () => REWRITTEN)

        expect(screen.queryByText('dos billones')).not.toBeInTheDocument()
        expect(screen.getByText('dos billetes')).toBeInTheDocument()
        expect(composer()).toHaveValue('')
        expect(redoButton()).toHaveFocus()
      })

      it('restores everything, and says nothing, when it was not saved', async () => {
        await cancelUnknown(async () => SAVED)

        expect(screen.getByText('dos billones')).toBeInTheDocument()
        expect(dimmed()).toHaveLength(0)
        expect(composer()).toHaveValue('Hola,')
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        expect(redoButton()).toHaveFocus()
      })

      it('says that the connection was lost when there is still no answer', async () => {
        await cancelUnknown(() => Promise.reject(new Error('offline')))

        expect(screen.getByRole('alert')).toHaveTextContent('The connection was lost.')
        expect(composer()).toHaveValue('Hola,')
        expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
      })
    })

    it('says so when it was not saved', async () => {
      const turn = await sendNewVersion()

      await turn.unconfirmed()

      expect(screen.getByRole('alert')).toHaveTextContent(
        'Your new version was not sent. It is still in the message box.'
      )
      expect(dimmed()).toHaveLength(2)
      expect(composer()).toHaveValue('dos billetes')
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    })

    it('offers Retry without an answer, which looks again', async () => {
      const turn = await sendNewVersion()
      vi.mocked(api.getMessages).mockRejectedValueOnce(new Error('offline'))
      await turn.unconfirmed()
      expect(screen.getByRole('alert')).toHaveTextContent(LOST)
      expect(composer()).toHaveValue('dos billetes')
      vi.mocked(api.getMessages).mockResolvedValue(REWRITTEN)

      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry' })))

      expect(screen.queryByText('dos billones')).not.toBeInTheDocument()
      expect(composer()).toHaveValue('')
      expect(screen.getByRole('alert')).toHaveTextContent('The connection was lost.')
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
      expect(api.streamChatMessage).toHaveBeenCalledTimes(1)
    })
  })

  describe('when the connection is lost on an ordinary message (012 FR-025)', () => {
    const sendOrdinary = async (text: string) => {
      const turn = await renderWithExchange()
      sendText(text)
      return turn
    }

    it('shows the message when it was saved, and empties the box', async () => {
      const turn = await sendOrdinary('gracias')
      vi.mocked(api.getMessages).mockResolvedValue([...SAVED, line(10, 'user', 'gracias')])

      await turn.unconfirmed()

      const message = screen.getByText('gracias').closest('article')!
      expect(within(message).getByRole('button', { name: 'Redo' })).toBeInTheDocument()
      expect(composer()).toHaveValue('')
      expect(screen.getByRole('alert')).toHaveTextContent(/The connection was lost\.(?! Your)/)
    })

    it('shows the reply too, without an error', async () => {
      const turn = await sendOrdinary('gracias')
      const answered = [line(10, 'user', 'gracias'), line(11, 'assistant', 'De nada.')]
      vi.mocked(api.getMessages).mockResolvedValue([...SAVED, ...answered])

      await turn.unconfirmed()

      expect(screen.getByText('De nada.')).toBeInTheDocument()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it.each([
      ['nothing newer was saved', 'dos billones', SAVED],
      ['only other words were saved', 'gracias', [...SAVED, line(10, 'user', 'otra cosa')]],
    ])('keeps the words when %s', async (_case, text, saved) => {
      const turn = await sendOrdinary(text)
      vi.mocked(api.getMessages).mockResolvedValue(saved)

      await turn.unconfirmed()

      expect(composer()).toHaveValue(text)
      expect(composer()).toBeEnabled()
      expect(screen.getByRole('alert')).toHaveTextContent(LOST)
    })

    it('keeps the words when the transcript cannot be read', async () => {
      const turn = await sendOrdinary('gracias')
      vi.mocked(api.getMessages).mockRejectedValue(new Error('offline'))

      await turn.unconfirmed()

      expect(composer()).toHaveValue('gracias')
      expect(screen.getByRole('alert')).toHaveTextContent(LOST)
    })

    it('finds the first message of a conversation', async () => {
      vi.mocked(api.getMessages).mockResolvedValue(SAVED.slice(0, 1))
      await renderResumed()
      const turn = captureRedo()
      sendText('hola')
      vi.mocked(api.getMessages).mockResolvedValue([SAVED[0], line(7, 'user', 'hola')])

      await turn.unconfirmed()

      expect(composer()).toHaveValue('')
      expect(screen.getByText('hola').closest('article')).toBeInTheDocument()
    })

    it('leaves an open Summary alone', async () => {
      vi.mocked(api.getConversationSummary).mockResolvedValue({
        status: 'too_early',
        message: 'Nothing yet.',
      })
      const turn = await sendOrdinary('gracias')
      fireEvent.click(screen.getByRole('button', { name: 'Summary' }))
      await screen.findByText('Nothing yet.')
      vi.mocked(api.getMessages).mockResolvedValue([...SAVED, line(10, 'user', 'gracias')])

      await turn.unconfirmed()

      expect(screen.getByText('Nothing yet.')).toBeInTheDocument()
      expect(api.getConversationSummary).toHaveBeenCalledTimes(1)
    })
  })

  it('clears an open Summary at once, and asks again after the new reply', async () => {
    const summaryOf = (text: string) =>
      ({
        status: 'ready',
        conversation_id: CONV_ID,
        conversation_language_name: 'Spanish',
        native_language_name: 'English',
        points: [{ conversation_language: text, english: text }],
      }) as api.ConversationSummary
    vi.mocked(api.getConversationSummary).mockResolvedValue(summaryOf('Pide billones.'))
    const turn = await sendNewVersion()
    fireEvent.click(screen.getByRole('button', { name: 'Summary' }))
    await screen.findByText('Pide billones.')
    vi.mocked(api.getConversationSummary).mockResolvedValue(summaryOf('Pide billetes.'))

    turn.saved(20)
    expect(screen.queryByText('Pide billones.')).not.toBeInTheDocument()
    expect(api.getConversationSummary).toHaveBeenCalledTimes(1)
    turn.token('Muy bien.')
    await turn.done(21)

    expect(await screen.findByText('Pide billetes.')).toBeInTheDocument()
    expect(api.getConversationSummary).toHaveBeenCalledTimes(2)
  })
})

describe('Chat — which screen opens (012 T092)', () => {
  const guidedConversation = { ...conversation, is_guided: true }
  const guidedAnswer = { next_step: 'open', outcomes: {}, state_number: 0, joined: null }

  beforeEach(() => {
    vi.mocked(api.getMessages).mockResolvedValue([])
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.startsWith('/api/guided') ? new Response(JSON.stringify(guidedAnswer)) : never()
      )
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const never = () => new Promise<Response>(() => {})

  it('starts nothing until it is known what the conversation is', async () => {
    vi.mocked(api.getConversation).mockReturnValue(new Promise(() => {}))

    renderChat()
    await act(async () => {})

    expect(screen.getByText('Connecting…')).toBeInTheDocument()
    expect(api.getMessages).not.toHaveBeenCalled()
    expect(api.streamChatOpen).not.toHaveBeenCalled()
  })

  it('opens a guided practice as one, and never as a role-play', async () => {
    vi.mocked(api.getConversation).mockResolvedValue(guidedConversation)

    renderChat()

    expect(await screen.findAllByText('Starting the conversation…')).not.toHaveLength(0)
    expect(api.streamChatOpen).not.toHaveBeenCalled()
    expect(api.getSuggestions).not.toHaveBeenCalled()
  })

  it('starts nothing when the conversation cannot be loaded, and offers Retry', async () => {
    vi.mocked(api.getConversation).mockRejectedValueOnce(new Error('Conversation not found'))
    renderChat()
    expect(await screen.findByRole('alert')).toHaveTextContent('Conversation not found')
    expect(api.streamChatOpen).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => expect(api.streamChatOpen).toHaveBeenCalledOnce())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('lets the learner leave while it loads', async () => {
    vi.mocked(api.getConversation).mockReturnValue(new Promise(() => {}))
    renderChat()

    fireEvent.click(screen.getByRole('button', { name: 'Back to Home' }))

    expect(mockNavigate).toHaveBeenCalledWith('/')
  })
})
