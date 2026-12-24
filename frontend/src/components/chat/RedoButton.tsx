import { useEffect, useRef, type CSSProperties } from 'react'
import { IconUndo } from '../shared/icons'

interface RedoButtonProps {
  onRedo: () => void
  /** True after a Cancel, until the button has had focus. */
  isFocusWanted: boolean
  markFocused: () => void
}

const buttonStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 'var(--space-1)',
  padding: '0 var(--space-2)',
  background: 'none',
  color: 'var(--color-text)',
  fontSize: 'var(--text-sm)',
  fontWeight: 'var(--weight-semibold)',
}

/** Under the learner's latest message: say it again (012 FR-013). */
export default function RedoButton({ onRedo, isFocusWanted, markFocused }: RedoButtonProps) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!isFocusWanted) return
    button.current?.focus()
    markFocused()
  }, [isFocusWanted, markFocused])
  return (
    <button ref={button} type="button" onClick={onRedo} style={buttonStyle}>
      <IconUndo />
      Redo
    </button>
  )
}
