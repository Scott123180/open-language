import { useEndChat } from '../../hooks/chat/useEndChat'
import ErrorBanner from '../shared/ErrorBanner'
import ChatHeader from './ChatHeader'
import { chatScreenStyle } from './chatScreenStyle'

interface ConversationLoadingProps {
  conversationId: number
  /** Null while it loads. */
  error: string | null
  onRetry: () => void
}

const noticeStyle = { padding: 'var(--space-4)', color: 'var(--color-text-muted)' }
const nothingToStop = () => {}

/** Until it is known whether a chat is a role-play or guided, neither may start (012 FR-032). */
export default function ConversationLoading(props: ConversationLoadingProps) {
  const { conversationId, error, onRetry } = props
  const endChat = useEndChat(conversationId, nothingToStop)
  return (
    <main style={chatScreenStyle}>
      <ChatHeader conversation={null} languageName="" onEndChat={endChat} />
      <div style={noticeStyle}>
        {error === null ? (
          <p aria-live="polite">Connecting…</p>
        ) : (
          <ErrorBanner message={error} onRetry={onRetry} />
        )}
      </div>
    </main>
  )
}
