import { useEffect, useRef, type RefObject } from 'react'
import type { GuidedScreen } from '../../services/guidedScreen'

/**
 * Turning the message box off takes focus away, and so does a Retry button that goes. When the
 * learner can send again, the box gets focus, unless the learner has moved on (012 ui-state §6). The
 * same when another goal takes the place of a card, with its buttons. Returns a way to say that a
 * focused button is about to go.
 */
export function useReturningFocus(
  { canSend, card }: GuidedScreen,
  requestFocus: () => void
): () => void {
  const goalId = card?.kind === 'goal' ? card.goal.id : null
  const isFocusLost = useRef(false)
  const markLost = () => {
    isFocusLost.current = true
  }
  useEffect(() => {
    if (!canSend) return
    if (isFocusLost.current && isFocusFree()) requestFocus()
    isFocusLost.current = false
    return markLost
    // Only when sending is turned on or off, or the goal is another one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canSend, goalId])
  return markLost
}

/** For a button that takes focus when it appears, but not from something that is being used. */
export function useFreeFocus(): RefObject<HTMLButtonElement> {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (isFocusFree()) button.current?.focus()
  }, [])
  return button
}

/** Nothing has focus, or something that was turned off while it had focus. */
export const isFocusFree = (): boolean =>
  document.activeElement === null ||
  document.activeElement === document.body ||
  document.activeElement.matches(':disabled')
