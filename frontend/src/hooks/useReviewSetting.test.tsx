import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../services/api'
import { useReviewSetting } from './useReviewSetting'

vi.mock('../services/api')

const stored = (settings: Partial<api.AppSettings>) =>
  vi.mocked(api.getSettings).mockResolvedValue(settings as api.AppSettings)

/** Renders the hook and waits until the stored setting was read, or could not be. */
const renderSetting = async () => {
  const { result } = renderHook(() => useReviewSetting())
  await waitFor(() => expect(api.getSettings).toHaveBeenCalled())
  return result
}

beforeEach(() => {
  vi.resetAllMocks()
})

describe('useReviewSetting', () => {
  it('is on when the learner left it on', async () => {
    stored({ review_before_sending: true })

    const result = await renderSetting()

    expect(result.current).toBe(true)
  })

  it('is off when the learner switched it off', async () => {
    stored({ review_before_sending: false })

    const result = await renderSetting()

    await waitFor(() => expect(result.current).toBe(false))
  })

  it('is on when the setting is missing', async () => {
    stored({})

    const result = await renderSetting()

    expect(result.current).toBe(true)
  })

  it('is on when the setting cannot be read', async () => {
    vi.mocked(api.getSettings).mockRejectedValue(new Error('offline'))

    const result = await renderSetting()

    expect(result.current).toBe(true)
  })
})
