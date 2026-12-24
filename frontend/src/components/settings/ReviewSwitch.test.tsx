import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ReviewSwitch from './ReviewSwitch'

const EXPLANATION =
  'See and fix what was heard before it is sent. When this is off, speech is sent as soon as you stop recording.'

const reviewSwitch = () => screen.getByRole('switch', { name: 'Review before sending' })

describe('ReviewSwitch', () => {
  it('is a switch with its name and explanation', () => {
    render(<ReviewSwitch isOn onChange={vi.fn()} />)

    expect(reviewSwitch()).toBeChecked()
    expect(reviewSwitch()).toHaveAccessibleDescription(EXPLANATION)
    expect(screen.getByText(EXPLANATION)).toBeInTheDocument()
  })

  it.each([true, false])('turns to the other state from %s', (isOn) => {
    const change = vi.fn()
    render(<ReviewSwitch isOn={isOn} onChange={change} />)

    fireEvent.click(reviewSwitch())

    expect(change).toHaveBeenCalledWith(!isOn)
  })

  it('also turns when its name is pressed', () => {
    const change = vi.fn()
    render(<ReviewSwitch isOn onChange={change} />)

    fireEvent.click(screen.getByText('Review before sending'))

    expect(change).toHaveBeenCalledWith(false)
  })
})
