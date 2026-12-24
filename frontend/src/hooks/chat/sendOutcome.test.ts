import { describe, expect, it, vi } from 'vitest'
import { firstOutcomeOf } from './sendOutcome'

const outcome = () => ({ onSaved: vi.fn(), onRefused: vi.fn() })

describe('firstOutcomeOf', () => {
  it('reports a message that was refused', () => {
    const reported = outcome()

    firstOutcomeOf(reported).onRefused()

    expect(reported.onRefused).toHaveBeenCalledTimes(1)
  })

  it('does not call a saved message refused when only its reply failed', () => {
    const reported = outcome()
    const first = firstOutcomeOf(reported)

    first.onSaved()
    first.onRefused()

    expect(reported.onSaved).toHaveBeenCalledTimes(1)
    expect(reported.onRefused).not.toHaveBeenCalled()
  })
})
