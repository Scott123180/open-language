import { act, render, renderHook, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useAnnouncement } from '../../hooks/useAnnouncement'
import LiveRegion from './LiveRegion'

const ARRIVED = 'Your words are in the message box.'

describe('LiveRegion', () => {
  it('is a polite region that is there before anything is said', () => {
    const { container } = render(<LiveRegion announcement={null} />)

    expect(container.firstElementChild).toHaveAttribute('aria-live', 'polite')
    expect(container.firstElementChild).toBeEmptyDOMElement()
  })

  it('says the announcement', () => {
    render(<LiveRegion announcement={{ id: 1, text: ARRIVED }} />)

    expect(screen.getByText(ARRIVED)).toBeInTheDocument()
  })

  it('announces the same text twice, as a new node each time', () => {
    const { result } = renderHook(() => useAnnouncement())
    act(() => result.current.announce(ARRIVED))
    const { rerender } = render(<LiveRegion announcement={result.current.announcement} />)
    const first = screen.getByText(ARRIVED)

    act(() => result.current.announce(ARRIVED))
    rerender(<LiveRegion announcement={result.current.announcement} />)

    expect(screen.getByText(ARRIVED)).not.toBe(first)
  })
})
