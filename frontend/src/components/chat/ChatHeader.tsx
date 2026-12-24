import type { CSSProperties, MouseEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Conversation } from '../../services/api'
import ConversationLanguageTag from './ConversationLanguageTag'
import ConversationLevelControl from './ConversationLevelControl'

interface ChatHeaderProps {
  /** Null until it has loaded. */
  conversation: Conversation | null
  languageName: string
  onEndChat: () => void
}

const headerStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0, 1fr) auto auto',
  alignItems: 'center',
  gap: '12px',
  padding: '0 16px',
  height: '52px',
  borderBottom: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
}
const backStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '4px',
  background: 'none',
  border: 'none',
  color: 'var(--color-text-muted)',
  cursor: 'pointer',
  fontSize: '0.85rem',
  padding: '6px 8px',
  borderRadius: 'var(--radius-md)',
  minWidth: 'unset',
  minHeight: 'unset',
}
const titleStyle: CSSProperties = {
  fontSize: '1.05rem',
  fontWeight: 600,
  margin: 0,
  color: 'var(--color-text)',
}
const subtitleStyle: CSSProperties = {
  fontSize: '0.75rem',
  color: 'var(--color-text-muted)',
  margin: 0,
  lineHeight: 1.2,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
}
const endChatStyle: CSSProperties = {
  padding: '5px 14px',
  background: 'var(--color-error)',
  color: 'var(--color-text-on-primary)',
  borderRadius: 'var(--radius-md)',
  fontSize: '0.85rem',
  minHeight: 'unset',
}

/** The way home, what this conversation is, its level, and End Chat. */
export default function ChatHeader({ conversation, languageName, onEndChat }: ChatHeaderProps) {
  return (
    <header style={headerStyle}>
      <BackHome />
      <div>
        <h1 style={titleStyle}>Chat</h1>
        {conversation && (
          <p style={subtitleStyle}>
            <ConversationLanguageTag name={languageName} />
            {conversation.scenario_title && ` · ${conversation.scenario_title}`}
          </p>
        )}
      </div>
      <ConversationLevelControl />
      <button onClick={onEndChat} style={endChatStyle}>
        End Chat
      </button>
    </header>
  )
}

const paint = (background: string, color: string) => (e: MouseEvent<HTMLButtonElement>) => {
  e.currentTarget.style.background = background
  e.currentTarget.style.color = color
}

function BackHome() {
  const navigate = useNavigate()
  return (
    <button
      onClick={() => navigate('/')}
      aria-label="Back to Home"
      style={backStyle}
      onMouseEnter={paint('var(--color-bg)', 'var(--color-text)')}
      onMouseLeave={paint('none', 'var(--color-text-muted)')}
    >
      <BackArrow />
      Home
    </button>
  )
}

function BackArrow() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="15 18 9 12 15 6" />
    </svg>
  )
}
