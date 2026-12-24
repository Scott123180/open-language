import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as motion from '../../services/motion'
import ExchangeMotion, { type ExchangeState } from './ExchangeMotion'

const motionOf = (state: ExchangeState, onGone = vi.fn()) => (
  <ExchangeMotion state={state} onGone={onGone}>
    <p>Hola</p>
  </ExchangeMotion>
)
const line = () => screen.getByText('Hola')
const wrapper = () => line().parentElement!.parentElement!

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ExchangeMotion (012 FR-016, FR-019, FR-072)', () => {
  it('leaves an ordinary line alone', () => {
    render(motionOf('still'))

    expect(wrapper()).not.toHaveAttribute('class')
    expect(wrapper()).not.toHaveAttribute('aria-hidden')
  })

  it('dims a line that is being redone, and keeps it readable for everyone', () => {
    render(motionOf('dimmed'))

    expect(wrapper()).toHaveClass('motion-dim')
    expect(wrapper()).not.toHaveAttribute('aria-hidden')
  })

  it('keeps what is inside when the line is dimmed and restored', () => {
    const { rerender } = render(motionOf('still'))
    const before = line()

    rerender(motionOf('dimmed'))
    rerender(motionOf('still'))

    expect(line()).toBe(before)
  })

  it('folds a replaced line away, hidden from screen readers', () => {
    const onGone = vi.fn()
    render(motionOf('leaving', onGone))
    expect(wrapper()).toHaveClass('motion-fold')
    expect(wrapper()).toHaveAttribute('aria-hidden', 'true')
    expect(onGone).not.toHaveBeenCalled()

    fireEvent.animationEnd(wrapper())

    expect(onGone).toHaveBeenCalledTimes(1)
  })

  it('does not take the end of another animation inside it for its own', () => {
    const onGone = vi.fn()
    render(motionOf('leaving', onGone))

    fireEvent.animationEnd(line())

    expect(onGone).not.toHaveBeenCalled()
  })

  it('is gone at once with reduced motion', () => {
    vi.spyOn(motion, 'prefersReducedMotion').mockReturnValue(true)
    const onGone = vi.fn()

    render(motionOf('leaving', onGone))

    expect(onGone).toHaveBeenCalledTimes(1)
  })
})
