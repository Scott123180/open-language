import ErrorBanner from '../shared/ErrorBanner'
import { secondaryButtonStyle } from './styles'

interface EpisodeErrorProps {
  message: string | null
  /** Left out when there is no host line to ask for again. */
  onRetry?: () => void
}

/** A failed line, in the provider's plain words, with Retry for the same line (FR-033), or a message that was not sent. */
export default function EpisodeError({ message, onRetry }: EpisodeErrorProps) {
  if (!message) return null
  return (
    <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', padding: 'var(--space-2) var(--space-4)' }}>
      <div style={{ flex: 1 }}>
        <ErrorBanner message={message} />
      </div>
      {onRetry && <button type="button" onClick={onRetry} style={secondaryButtonStyle}>Retry</button>}
    </div>
  )
}
