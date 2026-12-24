import type { CSSProperties } from 'react'

interface ComposerStripProps {
  text: string
  /** A second thing to know about the text. */
  note?: string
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
  flexShrink: 0,
  background: 'none',
  color: 'var(--color-text)',
  fontWeight: 'var(--weight-semibold)',
}

const textStyle: CSSProperties = { padding: '10px 0' }

/** One line above the message box about the text in it. The screen's live region announces it. */
export default function ComposerStrip({ text, note, onCancel }: ComposerStripProps) {
  return (
    <div style={stripStyle}>
      <div style={textStyle}>
        <p>{text}</p>
        {note && <p>{note}</p>}
      </div>
      {onCancel && (
        <button type="button" onClick={onCancel} style={cancelStyle}>
          Cancel
        </button>
      )}
    </div>
  )
}
