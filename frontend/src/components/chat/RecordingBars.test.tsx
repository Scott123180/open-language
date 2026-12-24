import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import RecordingBars from './RecordingBars'

describe('RecordingBars', () => {
  it('says that a recording is running', () => {
    render(<RecordingBars />)

    expect(screen.getByRole('status', { name: 'Recording' })).toBeInTheDocument()
  })

  it('moves its bars, each with the class that reduced motion switches off', () => {
    render(<RecordingBars />)

    const bars = [...screen.getByRole('status').children]
    expect(bars.length).toBeGreaterThan(1)
    bars.forEach((bar) => expect(bar).toHaveClass('motion-wave'))
  })
})
