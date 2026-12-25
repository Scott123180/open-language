import { useEffect, type CSSProperties, type RefObject } from 'react'
import { IconUndo } from '../shared/icons'

interface RedoButtonProps {
  buttonRef: RefObject<HTMLButtonElement>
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
  // Room for the focus ring when it is scrolled to.
  scrollMarginTop: 'var(--space-2)',
}

/** Under the learner's latest message: say it again (012 FR-013). */
export default function RedoButton({
  buttonRef,
  onRedo,
  isFocusWanted,
  markFocused,
}: RedoButtonProps) {
  useEffect(() => {
    if (!isFocusWanted) return
    buttonRef.current?.focus()
    markFocused()
  }, [buttonRef, isFocusWanted, markFocused])
  return (
    <button ref={buttonRef} type="button" onClick={onRedo} style={buttonStyle}>
      <IconUndo />
      Redo
    </button>
  )
}
