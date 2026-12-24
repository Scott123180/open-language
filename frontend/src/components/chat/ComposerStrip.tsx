import type { CSSProperties } from 'react'

interface ComposerStripProps {
  text: string
  onCancel?: () => void
}

const stripStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 'var(--space-2)',
  padding: '0 var(--space-4)',
  borderTop: '1px solid var(--color-border)',
  background: 'var(--color-bg-alt)',
  color: 'var(--color-text)',
  fontSize: 'var(--text-sm)',
}
const cancelStyle: CSSProperties = {
  background: 'none',
  color: 'var(--color-text)',
  fontWeight: 'var(--weight-semibold)',
}

/** One line above the message box about the text in it. The screen's live region announces it. */
export default function ComposerStrip({ text, onCancel }: ComposerStripProps) {
  return (
    <div style={stripStyle}>
      <p style={{ padding: '10px 0' }}>{text}</p>
      {onCancel && (
        <button type="button" onClick={onCancel} style={cancelStyle}>
          Cancel
        </button>
      )}
    </div>
  )
}
