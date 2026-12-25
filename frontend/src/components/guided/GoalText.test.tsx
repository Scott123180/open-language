import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import GoalText from './GoalText'

const GOAL = 'Say 🎉, and that you want two tickets for tomorrow morning.'
/** In whole characters, as the server counts. */
const START = Array.from(GOAL.split('tomorrow')[0]).length
const marks = () => document.querySelectorAll('mark')

describe('GoalText', () => {
  it('marks nothing by itself', () => {
    render(<GoalText text={GOAL} language="en" />)

    expect(screen.getByText(GOAL)).toHaveAttribute('lang', 'en')
    expect(marks()).toHaveLength(0)
  })

  it('marks the missing words with a wavy line, not by colour alone (FR-057, FR-073; G8.1)', () => {
    render(
      <GoalText
        text={GOAL}
        language="en"
        marks={[{ start: START, end: START + 'tomorrow morning'.length }]}
      />
    )

    expect(marks()).toHaveLength(1)
    expect(marks()[0]).toHaveTextContent(/^tomorrow morning$/)
    expect(marks()[0].style.textDecoration).toContain('wavy')
    expect(marks()[0]).toHaveClass('motion-mark')
    expect(marks()[0].parentElement).toHaveTextContent(GOAL)
  })
})
