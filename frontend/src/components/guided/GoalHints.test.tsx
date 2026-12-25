import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TICKETS, withHints } from '../../hooks/guided/guidedStates.test.utils'
import type { HintOffer } from '../../services/guidedHints'
import GoalHints from './GoalHints'

const LABELS = ['Hint', 'Next hint: how it starts', 'Next hint: full phrase', null]
const offerOf = (opened: number, over: Partial<HintOffer> = {}): HintOffer => ({
  ...{ label: LABELS[opened], isWaiting: false, isOff: false, message: null },
  ...over,
})

const renderHints = (
  opened: 0 | 1 | 2 | 3,
  { canListen = true, isListenOff = false, offer = {} } = {}
) => {
  const [onOpen, onListen] = [vi.fn(), vi.fn()]
  const show = (count: 0 | 1 | 2 | 3, over: Partial<HintOffer> = {}) => (
    <GoalHints
      goal={withHints(TICKETS, count)}
      offer={offerOf(count, over)}
      languages={{ native: 'en', target: 'es' }}
      onOpen={onOpen}
      {...{ swap: null, onSwap: vi.fn() }}
      onListen={canListen ? onListen : undefined}
      isListenOff={isListenOff}
    />
  )
  const { rerender } = render(show(opened, offer))
  const change = (count: 0 | 1 | 2 | 3, over?: Partial<HintOffer>) => rerender(show(count, over))
  return { onOpen, onListen, change }
}

const names = () => screen.queryAllByRole('button').map(({ textContent }) => textContent)

beforeEach(() => {
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo
})

describe('GoalHints — three steps (FR-046)', () => {
  it('shows no help, and offers a hint', () => {
    const { onOpen } = renderHints(0)
    expect(screen.queryByRole('group', { name: 'Hints' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Hint' }))

    expect(onOpen).toHaveBeenCalledOnce()
  })

  it('first lists key words with their meanings, and offers the start (G2.1, G2.2)', () => {
    renderHints(1)

    expect(screen.getByText('dos billetes').tagName).toBe('DT')
    expect(screen.getByText('dos billetes')).toHaveAttribute('lang', 'es')
    expect(screen.getByText('two tickets')).toHaveAttribute('lang', 'en')
    expect(names()).toEqual(['Next hint: how it starts'])
  })

  it('then adds how it could start, below the words (G3.1, G3.2)', () => {
    renderHints(2)

    const start = screen.getByText('Quiero dos billetes…')
    expect(start.parentElement).toHaveTextContent('It could start: Quiero dos billetes…')
    expect(start).toHaveAttribute('lang', 'es')
    expect(screen.getByText('two tickets').compareDocumentPosition(start)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )
    expect(names()).toEqual(['Next hint: full phrase'])
  })

  it('ends with the full phrase, and offers no more (G4.1, G4.4)', () => {
    renderHints(3)

    expect(screen.getByText('One way to say it')).toBeInTheDocument()
    expect(screen.getByText(/^Quiero dos billetes a Sevilla/)).toHaveAttribute('lang', 'es')
    expect(screen.getByText('Quiero dos billetes…')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /hint/i })).not.toBeInTheDocument()
  })

  it('has no control that sends or copies the phrase (G4.3)', () => {
    renderHints(3)

    expect(names()).toEqual(['Listen'])
  })
})

describe('GoalHints — Listen (FR-050)', () => {
  it('reads the phrase aloud', () => {
    const { onListen } = renderHints(3)

    fireEvent.click(screen.getByRole('button', { name: 'Listen' }))

    expect(onListen).toHaveBeenCalledOnce()
  })

  it('is off while the learner records: the microphone would hear it', () => {
    renderHints(3, { isListenOff: true })

    expect(screen.getByRole('button', { name: 'Listen' })).toBeDisabled()
  })

  it('is not offered without a voice', () => {
    renderHints(3, { canListen: false })

    expect(names()).toEqual([])
  })
})

describe('GoalHints — waiting and failing', () => {
  it('says that a hint is made, and keeps focus on a button that does nothing', () => {
    const { onOpen, change } = renderHints(0)
    const button = screen.getByRole('button', { name: 'Hint' })
    button.focus()

    change(0, { isWaiting: true, isOff: true, message: 'Preparing a hint…' })
    fireEvent.click(button)

    expect(screen.getByText('Preparing a hint…')).toBeInTheDocument()
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).toHaveFocus()
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('shows a message, and can be asked again (FR-051)', () => {
    const message = 'The hint could not be loaded. Please try again.'
    const { onOpen } = renderHints(1, { offer: { message } })
    expect(screen.getByText(message)).toBeInTheDocument()
    expect(screen.getByText('two tickets')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Next hint: how it starts' }))

    expect(onOpen).toHaveBeenCalledOnce()
  })

  it('keeps focus on the button when the next hint is offered', () => {
    const { change } = renderHints(0)
    screen.getByRole('button').focus()

    change(1)

    expect(screen.getByRole('button', { name: 'Next hint: how it starts' })).toHaveFocus()
  })
})

describe('GoalHints — motion and scrolling (G2.M, FR-071)', () => {
  const opened = () => document.querySelectorAll('.motion-open')

  it('opens each new hint, and leaves the earlier ones still', () => {
    const { change } = renderHints(0)

    change(1)
    expect(opened()).toHaveLength(1)
    const words = opened()[0]
    change(2)

    expect(opened()).toHaveLength(2)
    expect(opened()[0]).toBe(words)
  })

  it('does not open hints that were there already', () => {
    renderHints(2)

    expect(opened()).toHaveLength(0)
  })

  it('scrolls a new hint into sight, inside the hints only', () => {
    const { change } = renderHints(1)
    expect(Element.prototype.scrollTo).not.toHaveBeenCalled()

    change(2)

    const hints = screen.getByRole('group', { name: 'Hints' })
    expect(vi.mocked(Element.prototype.scrollTo).mock.instances).toEqual([hints])
  })
})
