import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import ScenarioCard from './ScenarioCard'

describe('ScenarioCard', () => {
  it('names the scenario and says what it is about', () => {
    render(<ScenarioCard title="Ordering Coffee" description="Order a coffee at a café." />)

    expect(screen.getByRole('heading', { name: 'Ordering Coffee' })).toBeInTheDocument()
    expect(screen.getByText('Order a coffee at a café.')).toBeInTheDocument()
  })

  it('holds the ways to start', () => {
    render(
      <ScenarioCard title="Ordering Coffee" description="Order a coffee at a café.">
        <button>Start Chat</button>
      </ScenarioCard>
    )

    expect(screen.getByRole('button', { name: 'Start Chat' })).toBeInTheDocument()
  })
})
