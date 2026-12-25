import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NEARLY, TICKETS, WINDOW, withHints } from '../../hooks/guided/guidedStates.test.utils'
import type { GuidedCard } from '../../services/guidedScreen'
import GoalCard from './GoalCard'

const NO_GOAL = 'Your next goal could not be loaded. The conversation is saved.'
const goalCard = (over: Partial<Extract<GuidedCard, { kind: 'goal' }>> = {}): GuidedCard => ({
  ...{
    kind: 'goal',
    goal: TICKETS,
    isMet: false,
    notice: null,
    hint: null,
    swap: null,
    decision: null,
  },
  ...over,
})

const renderCard = (card: GuidedCard) => {
  const onRetry = vi.fn()
  const onSwap = vi.fn()
  const languages = { native: 'en', target: 'es' }
  const show = (shown: GuidedCard) => (
    <GoalCard
      card={shown}
      languages={languages}
      onRetry={onRetry}
      onOpenHint={vi.fn()}
      onSwap={onSwap}
      {...{ onTryAgain: vi.fn(), onCheckAgain: vi.fn(), onContinue: vi.fn() }}
    />
  )
  const { rerender } = render(show(card))
  return { onRetry, onSwap, change: (next: GuidedCard) => rerender(show(next)) }
}

beforeEach(() => {
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo
})

const region = () => screen.getByRole('region', { name: 'Goal' })

describe('GoalCard — a goal (G1.1)', () => {
  it('names one goal, labelled, in the native language', () => {
    renderCard(goalCard())

    expect(region()).toHaveTextContent(`You want to say${TICKETS.text}`)
    expect(screen.getByText(TICKETS.text)).toHaveAttribute('lang', 'en')
  })

  it('has its own border again when it is met no longer', () => {
    const { change } = renderCard(goalCard())
    const before = region().style.cssText
    change(goalCard({ isMet: true }))
    expect(region().style.cssText).not.toBe(before)

    change(goalCard())

    expect(region().style.border).toBe('1px solid var(--color-border)')
  })

  it('takes focus itself when the last hint takes the button away', () => {
    const goal = (opened: 2 | 3, label: string | null) =>
      goalCard({
        goal: withHints(TICKETS, opened),
        hint: { label, isWaiting: false, isOff: false, message: null },
      })
    const { change } = renderCard(goal(2, 'Next hint: full phrase'))
    screen.getByRole('button', { name: 'Next hint: full phrase' }).focus()

    change(goal(3, null))

    expect(region()).toHaveFocus()
  })

  it('leaves focus in the message box when the last hint arrives', () => {
    const box = document.body.appendChild(document.createElement('input'))
    const goal = (opened: 2 | 3, label: string | null) =>
      goalCard({
        goal: withHints(TICKETS, opened),
        hint: { label, isWaiting: false, isOff: false, message: null },
      })
    const { change } = renderCard(goal(2, 'Next hint: full phrase'))
    box.focus()

    change(goal(3, null))

    expect(box).toHaveFocus()
    box.remove()
  })

  it('rises in, and each new goal does so again', () => {
    const { change } = renderCard(goalCard())
    const first = region()
    expect(first).toHaveClass('motion-rise')

    change(goalCard({ goal: WINDOW }))

    expect(region()).not.toBe(first)
  })

  it('says "Got it across" on the same card when the goal is met', () => {
    const { change } = renderCard(goalCard())
    const before = region()

    change(goalCard({ isMet: true }))

    expect(region()).toBe(before)
    expect(region()).toHaveTextContent('Got it across')
    expect(region()).toHaveTextContent(TICKETS.text)
  })
})

describe('GoalCard — a miss (G8)', () => {
  const decision = {
    ...{ attemptId: 'a1', kind: 'missed' as const, content: 'Quiero dos billetes' },
    ...{ feedback: NEARLY, marks: [{ start: 45, end: 61 }] },
  }
  const hint = { label: null, isWaiting: false, isOff: false, message: null }

  it('marks the goal, says what is missing, and keeps opened hints above the buttons', () => {
    renderCard(goalCard({ goal: withHints(TICKETS, 1), hint, decision }))

    expect(document.querySelector('mark')).toHaveTextContent('tomorrow morning')
    expect(region()).toHaveTextContent(NEARLY)
    const hints = screen.getByRole('group', { name: 'Hints' })
    const main = screen.getByRole('button', { name: 'Try again' })
    expect(hints.compareDocumentPosition(main)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it('gives focus to the main button, also when Hint had it', () => {
    const offered = { ...hint, label: 'Hint' }
    const { change } = renderCard(goalCard({ hint: offered }))
    screen.getByRole('button', { name: 'Hint' }).focus()

    change(goalCard({ hint, decision }))

    expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus()
  })
})

describe('GoalCard — waiting and failing', () => {
  it('says what is being prepared', () => {
    renderCard({ kind: 'waiting', text: 'Preparing your next goal…' })

    expect(region()).toHaveTextContent('Preparing your next goal…')
    expect(screen.queryByText('You want to say')).not.toBeInTheDocument()
  })

  it('says that the goal could not be loaded, and offers Retry with focus (G13.1)', () => {
    const { onRetry } = renderCard({ kind: 'failed', message: NO_GOAL, retry: 'goal' })
    const retry = screen.getByRole('button', { name: 'Retry' })
    expect(region()).toHaveTextContent(NO_GOAL)
    expect(retry).toHaveFocus()

    fireEvent.click(retry)

    expect(onRetry).toHaveBeenCalledWith('goal')
  })

  it('does not take focus from something the learner is using', () => {
    const elsewhere = document.body.appendChild(document.createElement('input'))
    elsewhere.focus()

    renderCard({ kind: 'failed', message: NO_GOAL, retry: 'goal' })

    expect(elsewhere).toHaveFocus()
    elsewhere.remove()
  })

  it('keeps the goal beside a message and its Retry', () => {
    const notice = { message: 'The connection was lost.', retry: 'state' as const }
    const { onRetry } = renderCard(goalCard({ notice }))
    expect(region()).toHaveTextContent(TICKETS.text)
    expect(region()).toHaveTextContent('The connection was lost.')

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(onRetry).toHaveBeenCalledWith('state')
  })
})

describe('GoalCard — something else (G12)', () => {
  const swap = { isWaiting: false, isOff: false, message: null }
  const hint = { label: null, ...swap }
  const somethingElse = () => screen.getByRole('button', { name: 'Something else' })

  it('offers it, also once every hint is open', () => {
    const { onSwap } = renderCard(goalCard({ goal: withHints(TICKETS, 3), hint, swap }))

    fireEvent.click(somethingElse())

    expect(onSwap).toHaveBeenCalledOnce()
  })

  it('keeps focus on it while it is off, and does nothing then', () => {
    const { onSwap, change } = renderCard(goalCard({ hint, swap }))
    somethingElse().focus()

    change(
      goalCard({
        hint,
        swap: { isWaiting: true, isOff: true, message: 'Finding something else…' },
      })
    )
    fireEvent.click(somethingElse())

    expect(onSwap).not.toHaveBeenCalled()
    expect(somethingElse()).toHaveFocus()
    expect(somethingElse()).toHaveAttribute('aria-disabled', 'true')
    expect(region()).toHaveTextContent('Finding something else…')
  })

  it('leaves it out when it is not offered', () => {
    renderCard(goalCard({ hint }))

    expect(screen.queryByRole('button', { name: 'Something else' })).not.toBeInTheDocument()
  })
})
