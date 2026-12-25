import type { CSSProperties } from 'react'
import { useFreeFocus } from '../../hooks/guided/useReturningFocus'
import { markedParts, wordsAsMarks } from '../../services/goalMarks'
import type { Decision } from '../../services/guidedDecision'
import { mainButtonStyle, otherButtonStyle } from './cardButtonStyles'

const feedbackStyle: CSSProperties = { flexShrink: 0, margin: '4px 0 8px', fontSize: '15px' }
/** Stay when the rest of the card scrolls. They cover the card's padding, as the goal does. */
const buttonsStyle: CSSProperties = {
  position: 'sticky',
  bottom: 'calc(-1 * var(--space-2))',
  marginBottom: 'calc(-1 * var(--space-2))',
  paddingBottom: 'var(--space-2)',
  background: 'var(--color-surface)',
  display: 'flex',
  flexWrap: 'wrap',
  flexShrink: 0,
  justifyContent: 'space-between',
  gap: 'var(--space-2)',
}

interface FeedbackTextProps {
  feedback: string
  /** What is marked in the goal, to be found again here. */
  markedWords: string[]
}

/** The screen's live region announces it. */
export function FeedbackText({ feedback, markedWords }: FeedbackTextProps) {
  const parts = markedParts(feedback, wordsAsMarks(feedback, markedWords))
  return (
    <p style={feedbackStyle}>
      {parts.map(({ text, isMarked }, index) =>
        isMarked ? <strong key={index}>{text}</strong> : <span key={index}>{text}</span>
      )}
    </p>
  )
}

export interface DecisionActions {
  onTryAgain: () => void
  onCheckAgain: () => void
  onContinue: () => void
}

/** Continue always works. The main button depends on whether the meaning was judged at all. */
export function DecisionButtons({
  decision,
  onContinue,
  ...retries
}: DecisionActions & { decision: Decision }) {
  const main = mainAction(decision, retries)
  const button = useFreeFocus()
  return (
    <div style={buttonsStyle}>
      <button type="button" onClick={onContinue} style={otherButtonStyle}>
        Continue
      </button>
      <button ref={button} type="button" onClick={main.act} style={mainButtonStyle}>
        {main.label}
      </button>
    </div>
  )
}

const mainAction = (
  { kind }: Decision,
  { onTryAgain, onCheckAgain }: Omit<DecisionActions, 'onContinue'>
) =>
  kind === 'failed'
    ? { label: 'Retry', act: onCheckAgain }
    : { label: 'Try again', act: onTryAgain }
