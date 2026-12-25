import { useEffect, useRef, type RefObject } from 'react'
import { scrollBehavior } from '../../services/motion'

interface LineInView {
  redoneRef: RefObject<HTMLDivElement>
  redoButtonRef: RefObject<HTMLButtonElement>
  endRef: RefObject<HTMLDivElement>
}

/**
 * Keeps in view what the learner is busy with: the newest line, or in a redo the message that is
 * redone (012 R4.1). The Redo button gets focus after Cancel, and then that comes first. `changes` are what may have moved it out of view.
 */
export function useLineInView(isRedoing: boolean, changes: readonly unknown[]): LineInView {
  const redoneRef = useRef<HTMLDivElement>(null)
  const redoButtonRef = useRef<HTMLButtonElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const button = redoButtonRef.current
    const newest = button && button === document.activeElement ? button : endRef.current
    // From its start: a long message may not fit, and below the button there is room for the reply.
    const shown = isRedoing ? redoneRef.current : newest
    shown?.scrollIntoView({ behavior: scrollBehavior() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRedoing, ...changes])
  return { redoneRef, redoButtonRef, endRef }
}
