import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useIsNarrow } from './useIsNarrow'

/** A window whose width a test can change. */
const stubWidth = (isNarrow: boolean) => {
  const query = Object.assign(new EventTarget(), { matches: isNarrow })
  vi.stubGlobal('matchMedia', () => query)
  return (matches: boolean) =>
    act(() => {
      query.matches = matches
      query.dispatchEvent(new Event('change'))
    })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useIsNarrow', () => {
  it('follows the width of the window, as when a phone is turned', () => {
    const resize = stubWidth(true)
    const { result } = renderHook(() => useIsNarrow())
    expect(result.current).toBe(true)

    resize(false)

    expect(result.current).toBe(false)
  })

  it('is false where the width cannot be asked for', () => {
    vi.stubGlobal('matchMedia', undefined)

    expect(renderHook(() => useIsNarrow()).result.current).toBe(false)
  })
})
