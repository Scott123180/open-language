import { useLayoutEffect, type AnimationEvent, type ReactNode } from 'react'
import { prefersReducedMotion } from '../../services/motion'

/** Dimmed while its message is being redone, and leaving once it was replaced. */
export type ExchangeState = 'still' | 'dimmed' | 'leaving'

interface ExchangeMotionProps {
  state: ExchangeState
  /** A line that is leaving can be removed now. */
  onGone: () => void
  children: ReactNode
}

const MOTION = { still: undefined, dimmed: 'motion-dim', leaving: 'motion-fold' }

/** One line of an exchange that can be redone (012 FR-016, FR-019, FR-071). Its elements are
 * always the same, so results that the learner opened inside survive a Cancel. */
export default function ExchangeMotion({ state, onGone, children }: ExchangeMotionProps) {
  const isLeaving = state === 'leaving'
  useLayoutEffect(() => {
    if (isLeaving && prefersReducedMotion()) onGone()
    // Once, when it starts to leave.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLeaving])
  const finish = ({ target, currentTarget }: AnimationEvent) => {
    if (isLeaving && target === currentTarget) onGone()
  }
  return (
    <div className={MOTION[state]} aria-hidden={isLeaving || undefined} onAnimationEnd={finish}>
      <div>{children}</div>
    </div>
  )
}
