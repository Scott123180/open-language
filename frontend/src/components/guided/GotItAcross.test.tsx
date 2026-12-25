import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import GotItAcross from './GotItAcross'

describe('GotItAcross', () => {
  it('says so in words, beside a tick that screen readers skip', () => {
    const { container } = render(<GotItAcross />)

    expect(screen.getByText('Got it across')).toBeInTheDocument()
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('draws the tick only when the goal was just met', () => {
    const { container, rerender } = render(<GotItAcross />)
    expect(container.querySelector('.motion-tick')).toBeNull()

    rerender(<GotItAcross isNew />)

    expect(container.querySelector('.motion-tick')).not.toBeNull()
  })
})
