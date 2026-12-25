import { useEffect, useRef, type RefObject } from 'react'
import { scrollBehavior } from '../../services/motion'

interface LineInView {
  redoneRef: RefObject<HTMLDivElement>
  endRef: RefObject<HTMLDivElement>
}

/**
 * Keeps in view what the learner is busy with: the newest line, or in a redo the message that is
 * redone (012 R4.1). `changes` are what may have moved it out of view.
 */
export function useLineInView(isRedoing: boolean, changes: readonly unknown[]): LineInView {
  const redoneRef = useRef<HTMLDivElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const line = isRedoing ? redoneRef.current : endRef.current
    // From its start, because a long message may not fit.
    line?.scrollIntoView({ behavior: scrollBehavior() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRedoing, ...changes])
  return { redoneRef, endRef }
}
