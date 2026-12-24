import { afterEach, describe, expect, it, vi } from 'vitest'
import { prefersReducedMotion, scrollBehavior } from './motion'

const stubPreference = (isReduced: boolean) => {
  const matchMedia = vi.fn().mockReturnValue({ matches: isReduced })
  vi.stubGlobal('matchMedia', matchMedia)
  return matchMedia
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('prefersReducedMotion (012 FR-072)', () => {
  it('is true when the learner asked for less motion', () => {
    const matchMedia = stubPreference(true)

    expect(prefersReducedMotion()).toBe(true)
    expect(matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)')
  })

  it('is false when the learner did not', () => {
    stubPreference(false)

    expect(prefersReducedMotion()).toBe(false)
  })

  it('is false where matchMedia does not exist', () => {
    vi.stubGlobal('matchMedia', undefined)

    expect(prefersReducedMotion()).toBe(false)
  })
})

describe('scrollBehavior (012 FR-072)', () => {
  it('jumps when the learner asked for less motion', () => {
    stubPreference(true)

    expect(scrollBehavior()).toBe('auto')
  })

  it('scrolls smoothly otherwise', () => {
    stubPreference(false)

    expect(scrollBehavior()).toBe('smooth')
  })
})
