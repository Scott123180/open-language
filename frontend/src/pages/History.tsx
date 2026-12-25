import { useEffect, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import ConversationRow from '../components/history/ConversationRow'
import { IconArrowLeft } from '../components/shared/icons'
import { usePodcastEpisodeIndex } from '../hooks/podcasts/usePodcastEpisodeIndex'
import { useOpenedConversation } from '../hooks/useOpenedConversation'
import * as api from '../services/api'

const pageStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  padding: '40px 16px',
  gap: '24px',
  minHeight: '100vh',
  background: 'var(--color-bg)',
}
const listStyle: CSSProperties = {
  listStyle: 'none',
  width: '100%',
  maxWidth: 'var(--width-wide)',
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
}

/** Past Chats: every conversation, with what was said in it. */
export default function History() {
  const conversations = useConversations()
  return (
    <main style={pageStyle}>
      <h1 style={{ fontSize: '1.75rem', fontWeight: 700 }}>Past Chats</h1>
      <Link to="/" className="back-link" style={{ alignSelf: 'flex-start' }}>
        <IconArrowLeft size={14} /> Back to Home
      </Link>
      {conversations === null && <p aria-live="polite">Loading…</p>}
      {conversations?.length === 0 && (
        <p style={{ color: 'var(--color-text-muted)' }}>No past conversations yet.</p>
      )}
      {conversations && conversations.length > 0 && <Rows conversations={conversations} />}
    </main>
  )
}

/** Null while they load. */
function useConversations(): api.Conversation[] | null {
  const [conversations, setConversations] = useState<api.Conversation[] | null>(null)
  useEffect(() => {
    api
      .getConversations()
      .then(setConversations)
      .catch(() => setConversations([]))
  }, [])
  return conversations
}

function Rows({ conversations }: { conversations: api.Conversation[] }) {
  const episodes = usePodcastEpisodeIndex()
  const { openedId, loadingId, messages, toggle } = useOpenedConversation()
  return (
    <ul style={listStyle}>
      {conversations.map((conversation) => (
        <ConversationRow
          key={conversation.id}
          conversation={conversation}
          episode={episodes[conversation.id]}
          isExpanded={openedId === conversation.id}
          isLoading={loadingId === conversation.id}
          messages={messages[conversation.id]}
          onToggle={() => void toggle(conversation.id)}
        />
      ))}
    </ul>
  )
}
