import { useState, type CSSProperties } from 'react'

interface ErrorBannerProps {
  message: string
  onDismiss?: () => void
  /** Left out when there is nothing to try again. */
  onRetry?: () => void
}

const bannerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '12px 16px',
  backgroundColor: 'var(--color-error-subtle)',
  border: '1px solid var(--color-error)',
  borderRadius: 'var(--radius-md)',
  color: 'var(--color-error)',
  gap: '12px',
}
const retryStyle: CSSProperties = {
  flexShrink: 0,
  marginLeft: 'auto',
  padding: '0 var(--space-3)',
  background: 'none',
  color: 'var(--color-error)',
  border: '1px solid var(--color-error)',
  borderRadius: 'var(--radius-md)',
}
const dismissStyle: CSSProperties = {
  background: 'none',
  color: 'var(--color-error)',
  fontSize: '1.25rem',
  lineHeight: 1,
  padding: '0 4px',
  flexShrink: 0,
}

export default function ErrorBanner({ message, onDismiss, onRetry }: ErrorBannerProps) {
  const [visible, setVisible] = useState(true)
  if (!visible) return null
  const handleDismiss = () => {
    setVisible(false)
    onDismiss?.()
  }
  return (
    <div role="alert" aria-live="assertive" style={bannerStyle}>
      <span>{message}</span>
      {onRetry && <RetryButton onRetry={onRetry} />}
      <button onClick={handleDismiss} aria-label="Dismiss error" style={dismissStyle}>
        &times;
      </button>
    </div>
  )
}

function RetryButton({ onRetry }: { onRetry: () => void }) {
  return (
    <button type="button" onClick={onRetry} style={retryStyle}>
      Retry
    </button>
  )
}
