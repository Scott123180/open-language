import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLineInView } from './useLineInView'

const scroll = vi.fn()
/** What was scrolled to, in order. */
const scrolledTo = () => scroll.mock.instances.map((element) => (element as HTMLElement).dataset.is)

function Lines({ isRedoing = false, newest = 'one' }: { isRedoing?: boolean; newest?: string }) {
  const { redoneRef, redoButtonRef, endRef } = useLineInView(isRedoing, [newest])
  return (
    <>
      <div ref={redoneRef} data-is="line">
        <button ref={redoButtonRef} data-is="button">
          Redo
        </button>
      </div>
      <div ref={endRef} data-is="end" />
    </>
  )
}

beforeEach(() => {
  Element.prototype.scrollIntoView = scroll
})
afterEach(() => {
  scroll.mockReset()
})

describe('useLineInView (012 R4.1, FR-073)', () => {
  it('shows the newest line', () => {
    render(<Lines />)

    expect(scrolledTo()).toEqual(['end'])
  })

  it('shows the message that is redone', () => {
    render(<Lines isRedoing />)

    expect(scrolledTo()).toEqual(['line'])
  })

  it('keeps the Redo button in view while it has focus, whatever else changes', () => {
    const { rerender } = render(<Lines isRedoing />)
    act(() => screen.getByRole('button').focus())

    rerender(<Lines />)
    rerender(<Lines newest="two" />)

    expect(scrolledTo()).toEqual(['line', 'button', 'button'])
  })

  it('shows the newest line again once focus has gone elsewhere', () => {
    const { rerender } = render(<Lines />)
    act(() => screen.getByRole('button').focus())
    act(() => screen.getByRole('button').blur())

    rerender(<Lines newest="two" />)

    expect(scrolledTo()).toEqual(['end', 'end'])
  })
})
