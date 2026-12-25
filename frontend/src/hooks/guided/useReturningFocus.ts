import { useEffect, useRef } from 'react'

/**
 * Turning the message box off takes focus away, and so does a Retry button that goes. When the
 * box is on again it gets focus, unless the learner has moved on (012 ui-state §6). Returns a way
 * to say that a focused button is about to go.
 */
export function useReturningFocus(isBoxOn: boolean, requestFocus: () => void): () => void {
  const isFocusLost = useRef(false)
  const markLost = () => {
    isFocusLost.current = true
  }
  useEffect(() => {
    if (!isBoxOn) return
    if (isFocusLost.current && isFocusFree()) requestFocus()
    isFocusLost.current = false
    return markLost
    // Only when the box is turned on or off.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isBoxOn])
  return markLost
}

/** Nothing has focus, or something that was turned off while it had focus. */
export const isFocusFree = (): boolean =>
  document.activeElement === null ||
  document.activeElement === document.body ||
  document.activeElement.matches(':disabled')
