import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ComposerStrip from './ComposerStrip'

describe('ComposerStrip', () => {
  it('shows a note without a button', () => {
    render(<ComposerStrip text="This may have been misheard." />)

    expect(screen.getByText('This may have been misheard.')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('offers Cancel when there is something to cancel', () => {
    const cancel = vi.fn()
    render(<ComposerStrip text="Redoing your last message" onCancel={cancel} />)

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(cancel).toHaveBeenCalledTimes(1)
  })

  it('has room for a second note beside its first', () => {
    render(<ComposerStrip text="Redoing your last message" note="This may have been misheard." />)

    expect(screen.getByText('Redoing your last message')).toBeInTheDocument()
    expect(screen.getByText('This may have been misheard.')).toBeInTheDocument()
  })
})
