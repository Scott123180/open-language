import { describe, expect, it } from 'vitest'
import { TICKETS, withHints } from '../hooks/guided/guidedStates.test.utils'
import { newestHint } from './guidedHints'

describe('newestHint — for those who do not see it', () => {
  it.each([
    [0, null],
    [1, 'dos billetes: two tickets. mañana por la mañana: tomorrow morning.'],
    [2, 'It could start: Quiero dos billetes…'],
    [3, 'One way to say it: Quiero dos billetes a Sevilla para mañana por la mañana.'],
  ] as const)('with %i open', (opened, text) => {
    expect(newestHint(withHints(TICKETS, opened))).toBe(text)
  })
})
