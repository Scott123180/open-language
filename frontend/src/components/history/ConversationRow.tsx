import type { CSSProperties } from 'react'
import type { Conversation, Message } from '../../services/api'
import type { EpisodeSummaryRow } from '../../services/podcastsApi'
import EpisodeRowLink from '../podcasts/EpisodeRowLink'

interface ConversationRowProps {
  conversation: Conversation
  /** Set for a podcast episode. */
  episode: EpisodeSummaryRow | undefined
  isExpanded: boolean
  isLoading: boolean
  /** Undefined until they have been loaded. */
  messages: Message[] | undefined
  onToggle: () => void
}

const rowStyle: CSSProperties = {
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-lg)',
  overflow: 'hidden',
}
const headStyle: CSSProperties = {
  width: '100%',
  textAlign: 'left',
  padding: '16px',
  background: 'none',
  border: 'none',
  cursor: 'pointer',
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
  color: 'var(--color-text)',
}
const titleStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  flexWrap: 'wrap',
}
const tagStyle: CSSProperties = {
  padding: '1px 8px',
  fontSize: '0.75rem',
  color: 'var(--color-text-muted)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-lg)',
}
const mutedStyle: CSSProperties = { fontSize: '0.875rem', color: 'var(--color-text-muted)' }
const messagesStyle: CSSProperties = {
  borderTop: '1px solid var(--color-border)',
  padding: '12px 16px',
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
}

/** One past conversation, which opens to show what was said. */
export default function ConversationRow(props: ConversationRowProps) {
  const { conversation, episode, isExpanded, isLoading, messages, onToggle } = props
  return (
    <li style={rowStyle}>
      <button onClick={onToggle} aria-expanded={isExpanded} style={headStyle}>
        <Title conversation={conversation} />
        <span style={mutedStyle}>{formatDate(conversation.started_at)}</span>
        <Status status={conversation.status} />
      </button>
      <EpisodeRowLink row={episode} />
      {isExpanded && <SaidLines isLoading={isLoading} messages={messages} />}
    </li>
  )
}

/** A conversation keeps its language and its kind, whatever is selected now (FR-012, 012 FR-032). */
function Title({ conversation }: { conversation: Conversation }) {
  return (
    <span style={titleStyle}>
      <span style={{ fontWeight: 600 }}>{conversation.scenario_title}</span>
      <span style={tagStyle}>{conversation.target_language_name}</span>
      {conversation.is_guided && <span style={tagStyle}>Guided</span>}
    </span>
  )
}

function Status({ status }: { status: string }) {
  const color = status === 'completed' ? 'var(--color-success)' : 'var(--color-text-muted)'
  return <span style={{ fontSize: '0.75rem', color }}>{status}</span>
}

const lineStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
  maxWidth: '80%',
}
const bubbleStyle: CSSProperties = {
  padding: '8px 12px',
  borderRadius: 'var(--radius-lg)',
  fontSize: 'var(--text-sm)',
  lineHeight: 'var(--leading-relaxed)',
}
const LOOKS: Record<Message['role'], { line: CSSProperties; bubble: CSSProperties }> = {
  user: {
    line: { ...lineStyle, alignSelf: 'flex-end', textAlign: 'right' },
    bubble: {
      ...bubbleStyle,
      textAlign: 'left',
      background: 'var(--color-primary)',
      color: 'var(--color-text-on-primary)',
    },
  },
  assistant: {
    line: { ...lineStyle, alignSelf: 'flex-start' },
    bubble: {
      ...bubbleStyle,
      background: 'var(--color-surface-raised)',
      color: 'var(--color-text)',
    },
  },
}

function SaidLines({ isLoading, messages }: Pick<ConversationRowProps, 'isLoading' | 'messages'>) {
  return (
    <div style={messagesStyle}>
      {isLoading && (
        <p aria-live="polite" style={mutedStyle}>
          Loading messages…
        </p>
      )}
      {messages?.map((message) => (
        <SaidLine key={message.id} message={message} />
      ))}
      {messages?.length === 0 && <p style={mutedStyle}>No messages.</p>}
    </div>
  )
}

function SaidLine({ message: { role, content } }: { message: Message }) {
  const { line, bubble } = LOOKS[role]
  return (
    <div style={line}>
      <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{role}</span>
      <span style={bubble}>{content}</span>
    </div>
  )
}

const formatDate = (iso: string): string =>
  new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
