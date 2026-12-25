import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../services/api'
import ChatHeader from './ChatHeader'

vi.mock('../../services/api')

const conversationOf = (is_guided: boolean) =>
  ({ id: 1, scenario_title: 'Buy a Train Ticket', is_guided }) as api.Conversation

const renderHeader = (conversation: api.Conversation) =>
  render(
    <MemoryRouter>
      <ChatHeader conversation={conversation} languageName="Spanish" onEndChat={vi.fn()} />
    </MemoryRouter>
  )

beforeEach(() => {
  vi.mocked(api.getSettings).mockReturnValue(new Promise(() => {}))
  vi.mocked(api.getConversationLevels).mockReturnValue(new Promise(() => {}))
})

describe('ChatHeader', () => {
  it('says "Guided" after the language and the scenario (012 FR-032)', () => {
    renderHeader(conversationOf(true))

    expect(screen.getByRole('banner')).toHaveTextContent('Spanish · Buy a Train Ticket · Guided')
  })

  it('does not say so for a role-play', () => {
    renderHeader(conversationOf(false))

    expect(screen.getByRole('banner')).toHaveTextContent('Spanish · Buy a Train Ticket')
    expect(screen.queryByText(/guided/i)).not.toBeInTheDocument()
  })
})
