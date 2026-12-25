import type { CSSProperties, MouseEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useIsNarrow } from '../../hooks/useIsNarrow'
import type { Conversation } from '../../services/api'
import ConversationLanguageTag from './ConversationLanguageTag'
import ConversationLevelControl from './ConversationLevelControl'

interface ChatHeaderProps {
  /** Null until it has loaded. */
  conversation: Conversation | null
  languageName: string
  onEndChat: () => void
}

/** One row. It wraps only if the learner's text size leaves no other way. */
const headerStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  flexShrink: 0,
  gap: '4px 8px',
  padding: '3px 16px 4px',
  minHeight: '52px',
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
/** Never narrower than the language and "Guided". */
const namesStyle: CSSProperties = { flex: '1 1 0', minWidth: 'min-content' }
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
  display: 'flex',
  whiteSpace: 'pre',
}
/** Only the scene gives way on a narrow screen, to nothing if it must (012 FR-032). */
const sceneStyle: CSSProperties = {
  flexGrow: 1,
  width: 0,
  maxWidth: 'max-content',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
}
const endChatStyle: CSSProperties = {
  marginLeft: 'auto',
  padding: '5px 14px',
  background: 'var(--color-error)',
  color: 'var(--color-text-on-primary)',
  borderRadius: 'var(--radius-md)',
  fontSize: '0.85rem',
  minHeight: 'unset',
}

/** The way home, what this conversation is, its level, and End Chat. See also ConversationTools. */
export default function ChatHeader({ conversation, languageName, onEndChat }: ChatHeaderProps) {
  const isNarrow = useIsNarrow()
  return (
    <header style={headerStyle}>
      <BackHome />
      <div style={namesStyle}>
        <h1 style={titleStyle}>Chat</h1>
        {conversation && <Subtitle conversation={conversation} languageName={languageName} />}
      </div>
      {!isNarrow && <ConversationLevelControl />}
      <button onClick={onEndChat} style={endChatStyle}>
        End Chat
      </button>
    </header>
  )
}

interface SubtitleProps {
  conversation: Conversation
  languageName: string
}

function Subtitle({ conversation, languageName }: SubtitleProps) {
  const { scenario_title, is_guided } = conversation
  return (
    <p style={subtitleStyle}>
      <ConversationLanguageTag name={languageName} />
      {scenario_title && <span style={sceneStyle}> · {scenario_title}</span>}
      {is_guided && <span> · Guided</span>}
    </p>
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
