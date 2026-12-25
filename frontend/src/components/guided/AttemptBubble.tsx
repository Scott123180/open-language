import type { CSSProperties } from 'react'
import { CHECKING_MEANING, type ShownAttempt } from '../../services/guidedDecision'

const attemptStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-end',
  gap: 'var(--space-3)',
  marginBottom: 'var(--space-3)',
}
/** Dashed, and not filled: the partner has not heard it. */
const wordsStyle: CSSProperties = {
  maxWidth: '75%',
  padding: '10px 14px',
  color: 'var(--color-text)',
  border: '1.5px dashed var(--color-text-muted)',
  borderRadius: 'var(--radius-lg)',
  lineHeight: 'var(--leading-relaxed)',
}
const statusStyle: CSSProperties = {
  fontSize: 'var(--text-sm)',
  color: 'var(--color-text-muted)',
}

/** What the learner said, until it joins the conversation (012 FR-052, FR-053). */
export default function AttemptBubble({ content, isChecking }: ShownAttempt) {
  return (
    <article aria-label="Your attempt, not sent yet" style={attemptStyle}>
      <div style={wordsStyle}>{content}</div>
      {isChecking && <p style={statusStyle}>{CHECKING_MEANING}</p>}
    </article>
  )
}
