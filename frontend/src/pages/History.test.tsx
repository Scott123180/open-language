import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import History from './History'
import * as api from '../services/api'
import * as podcasts from '../services/podcastsApi'

vi.mock('../services/api')
vi.mock('../services/podcastsApi')

const mockConversations: api.Conversation[] = [
  {
    id: 1,
    scenario_id: 'buy-train-ticket',
    scenario_title: 'Buy a Train Ticket',
    target_language: 'es',
    native_language: 'en',
    target_language_name: 'Spanish',
    native_language_name: 'English',
    status: 'completed',
    started_at: '2026-03-15T10:00:00Z',
    ended_at: '2026-03-15T10:20:00Z',
    llm_model: 'llama3.1',
    custom_prompt: null,
    is_guided: false,
  },
  {
    id: 2,
    scenario_id: 'order-coffee',
    scenario_title: 'Ordering Coffee',
    target_language: 'es',
    native_language: 'en',
    target_language_name: 'Spanish',
    native_language_name: 'English',
    status: 'active',
    started_at: '2026-03-16T09:00:00Z',
    ended_at: null,
    llm_model: 'llama3.1',
    custom_prompt: null,
    is_guided: false,
  },
]

const mockMessages: api.Message[] = [
  {
    id: 10,
    conversation_id: 1,
    role: 'assistant',
    content: 'Hola, ¿en qué puedo ayudarte?',
    input_source: null,
    created_at: '2026-03-15T10:01:00Z',
    tts_audio_path: null,
  },
  {
    id: 11,
    conversation_id: 1,
    role: 'user',
    content: 'Quiero un billete para Madrid.',
    input_source: 'keyboard',
    created_at: '2026-03-15T10:02:00Z',
    tts_audio_path: null,
  },
]

function renderHistory() {
  return render(
    <MemoryRouter>
      <History />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(podcasts.listEpisodes).mockResolvedValue([])
})

describe('History page', () => {
  it('shows loading state while fetching', () => {
    vi.mocked(api.getConversations).mockReturnValue(new Promise(() => {}))
    renderHistory()
    expect(screen.getByText(/loading/i)).toBeInTheDocument()
  })

  it('renders a list of conversations with scenario title and formatted date', async () => {
    vi.mocked(api.getConversations).mockResolvedValue(mockConversations)
    renderHistory()
    await waitFor(() => expect(screen.getByText('Buy a Train Ticket')).toBeInTheDocument())
    expect(screen.getByText('Ordering Coffee')).toBeInTheDocument()
    // formatted date should appear for both conversations
    expect(screen.getAllByText(/2026/i).length).toBeGreaterThanOrEqual(2)
  })

  it('shows "No past conversations yet" when list is empty', async () => {
    vi.mocked(api.getConversations).mockResolvedValue([])
    renderHistory()
    await waitFor(() => expect(screen.getByText(/no past conversations yet/i)).toBeInTheDocument())
  })

  it('clicking a conversation expands inline messages', async () => {
    vi.mocked(api.getConversations).mockResolvedValue(mockConversations)
    vi.mocked(api.getMessages).mockResolvedValue(mockMessages)
    renderHistory()
    await waitFor(() => screen.getByText('Buy a Train Ticket'))

    fireEvent.click(screen.getByText('Buy a Train Ticket'))

    await waitFor(() =>
      expect(screen.getByText('Hola, ¿en qué puedo ayudarte?')).toBeInTheDocument(),
    )
    expect(screen.getByText('Quiero un billete para Madrid.')).toBeInTheDocument()
    expect(api.getMessages).toHaveBeenCalledWith(1)
  })

  it('clicking an expanded conversation collapses it', async () => {
    vi.mocked(api.getConversations).mockResolvedValue(mockConversations)
    vi.mocked(api.getMessages).mockResolvedValue(mockMessages)
    renderHistory()
    await waitFor(() => screen.getByText('Buy a Train Ticket'))

    // expand
    fireEvent.click(screen.getByText('Buy a Train Ticket'))
    await waitFor(() => screen.getByText('Hola, ¿en qué puedo ayudarte?'))

    // collapse
    fireEvent.click(screen.getByText('Buy a Train Ticket'))
    await waitFor(() =>
      expect(screen.queryByText('Hola, ¿en qué puedo ayudarte?')).not.toBeInTheDocument(),
    )
  })
})

describe('History page — conversation languages (006)', () => {
  const german: api.Conversation = {
    ...mockConversations[1],
    id: 3,
    scenario_title: 'Im Café',
    target_language: 'de',
    target_language_name: 'German',
  }

  it('labels each conversation with its own language', async () => {
    vi.mocked(api.getConversations).mockResolvedValue([mockConversations[0], german])
    renderHistory()

    const spanishRow = await screen.findByRole('button', { name: /Buy a Train Ticket/ })
    const germanRow = screen.getByRole('button', { name: /Im Café/ })
    expect(within(spanishRow).getByText('Spanish')).toBeInTheDocument()
    expect(within(germanRow).getByText('German')).toBeInTheDocument()
  })

  it('includes the language in the row name', async () => {
    vi.mocked(api.getConversations).mockResolvedValue([german])
    renderHistory()

    expect(await screen.findByRole('button', { name: /Im Café.*German/ })).toBeInTheDocument()
  })
})

describe('History page — podcast episodes (007)', () => {
  const episodeRow: podcasts.EpisodeSummaryRow = {
    conversation_id: 2,
    show_title: 'Ordering Coffee',
    format: 'one_host',
    format_label: 'One host',
    host_names: ['Lucía'],
    language: 'es',
    language_name: 'Spanish',
    status: 'active',
  }

  it('labels a podcast row and links to the episode', async () => {
    vi.mocked(api.getConversations).mockResolvedValue(mockConversations)
    vi.mocked(podcasts.listEpisodes).mockResolvedValue([episodeRow])

    renderHistory()

    expect(await screen.findByText('Podcast · One host · Lucía')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /continue episode/i })).toHaveAttribute('href', '/podcasts/episodes/2')
  })

  it('leaves roleplay rows as they were', async () => {
    vi.mocked(api.getConversations).mockResolvedValue(mockConversations)
    vi.mocked(podcasts.listEpisodes).mockResolvedValue([episodeRow])

    renderHistory()

    await screen.findByText('Podcast · One host · Lucía')
    expect(screen.getAllByText(/Podcast ·/)).toHaveLength(1)
    expect(screen.getAllByRole('link', { name: /continue episode/i })).toHaveLength(1)
  })

  it('shows every row as a roleplay when the episode list is unavailable', async () => {
    vi.mocked(api.getConversations).mockResolvedValue(mockConversations)
    vi.mocked(podcasts.listEpisodes).mockRejectedValue(new Error('offline'))

    renderHistory()

    await screen.findByText('Buy a Train Ticket')
    expect(screen.queryByText(/Podcast ·/)).not.toBeInTheDocument()
  })
})

describe('History page — guided practice (012 FR-032)', () => {
  it('tags a guided conversation, and only that one', async () => {
    const [guided, roleplay] = mockConversations
    vi.mocked(api.getConversations).mockResolvedValue([{ ...guided, is_guided: true }, roleplay])
    renderHistory()

    const row = await screen.findByRole('button', { name: /Buy a Train Ticket.*Guided/ })
    expect(within(row).getByText('Guided')).toBeInTheDocument()
    expect(screen.getAllByText('Guided')).toHaveLength(1)
  })
})
