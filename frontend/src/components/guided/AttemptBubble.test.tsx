import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import AttemptBubble from './AttemptBubble'

const attempt = () => screen.getByRole('article', { name: 'Your attempt, not sent yet' })

describe('AttemptBubble — not a message yet (FR-052, FR-053; G7.2)', () => {
  it('has a dashed outline, and says that it is being checked', () => {
    render(<AttemptBubble content="Quiero dos billetes." isChecking />)

    expect(screen.getByText('Quiero dos billetes.').style.border).toContain('dashed')
    expect(attempt()).toHaveTextContent('Checking your meaning…')
  })

  it('stays dashed once it was checked', () => {
    render(<AttemptBubble content="Quiero dos billetes." isChecking={false} />)

    expect(screen.getByText('Quiero dos billetes.').style.border).toContain('dashed')
    expect(attempt()).not.toHaveTextContent('Checking')
  })

  it('offers no learning tools: nothing was said yet', () => {
    render(<AttemptBubble content="Quiero dos billetes." isChecking={false} />)

    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
