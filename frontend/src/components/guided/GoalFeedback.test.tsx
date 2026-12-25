import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Decision } from '../../services/guidedDecision'
import { DecisionButtons, FeedbackText } from './GoalFeedback'

const MISSED = "Nearly. You didn't say when: tomorrow morning."
const decisionOf = (kind: Decision['kind']): Decision => ({
  ...{ kind, attemptId: 'a1', content: 'Quiero dos billetes.' },
  ...{ feedback: MISSED, marks: [] },
})

const renderButtons = (kind: Decision['kind']) => {
  const actions = { onTryAgain: vi.fn(), onCheckAgain: vi.fn(), onContinue: vi.fn() }
  render(<DecisionButtons decision={decisionOf(kind)} {...actions} />)
  return actions
}
const names = () => screen.getAllByRole('button').map(({ textContent }) => textContent)
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const isFilled = (name: string) =>
  screen.getByRole('button', { name }).style.background === 'var(--color-primary)'

describe('DecisionButtons (FR-057, FR-058, FR-062; G8.2)', () => {
  it.each(['missed', 'native'] as const)('%s: Try again is the main one, with focus', (kind) => {
    const { onTryAgain, onContinue } = renderButtons(kind)

    expect(names()).toEqual(['Continue', 'Try again'])
    expect([isFilled('Try again'), isFilled('Continue')]).toEqual([true, false])
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus()
    press('Try again')
    press('Continue')
    expect(onTryAgain).toHaveBeenCalledOnce()
    expect(onContinue).toHaveBeenCalledOnce()
  })

  it('failed: Retry is the main one, and Continue is there too', () => {
    const { onCheckAgain, onTryAgain } = renderButtons('failed')

    expect(names()).toEqual(['Continue', 'Retry'])
    expect(screen.getByRole('button', { name: 'Retry' })).toHaveFocus()
    press('Retry')
    expect(onCheckAgain).toHaveBeenCalledOnce()
    expect(onTryAgain).not.toHaveBeenCalled()
  })
})

describe('FeedbackText (G8.1)', () => {
  it('stresses the words that are marked in the goal', () => {
    render(<FeedbackText feedback={MISSED} markedWords={['tomorrow morning']} />)

    expect(screen.getByText('tomorrow morning').tagName).toBe('STRONG')
    expect(screen.getByText('tomorrow morning').parentElement).toHaveTextContent(MISSED)
  })
})
