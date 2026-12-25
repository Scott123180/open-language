import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TICKETS, WINDOW } from '../../hooks/guided/guidedStates.test.utils'
import type { GuidedCard } from '../../services/guidedScreen'
import GoalCard from './GoalCard'

const NO_GOAL = 'Your next goal could not be loaded. The conversation is saved.'
const goalCard = (over: Partial<Extract<GuidedCard, { kind: 'goal' }>> = {}): GuidedCard => ({
  ...{ kind: 'goal', goal: TICKETS, isMet: false, notice: null },
  ...over,
})

const renderCard = (card: GuidedCard) => {
  const onRetry = vi.fn()
  const show = (shown: GuidedCard) => (
    <GoalCard card={shown} nativeLanguage="en" onRetry={onRetry} />
  )
  const { rerender } = render(show(card))
  return { onRetry, change: (next: GuidedCard) => rerender(show(next)) }
}

const region = () => screen.getByRole('region', { name: 'Goal' })

describe('GoalCard — a goal (G1.1)', () => {
  it('names one goal, labelled, in the native language', () => {
    renderCard(goalCard())

    expect(region()).toHaveTextContent(`You want to say${TICKETS.text}`)
    expect(screen.getByText(TICKETS.text)).toHaveAttribute('lang', 'en')
  })

  it('offers no control that does nothing yet', () => {
    renderCard(goalCard())

    expect(screen.queryByRole('button')).not.toBeInTheDocument()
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
