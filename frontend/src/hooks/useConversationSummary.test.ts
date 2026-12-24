import { renderHook, waitFor, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as api from '../services/api'
import { useConversationSummary } from './useConversationSummary'

vi.mock('../services/api')

const ready: api.ConversationSummary = {
  status: 'ready',
  conversation_id: 57,
  up_to_message_id: 9,
  conversation_language: 'de',
  conversation_language_name: 'German',
  native_language_name: 'English',
  points: [{ conversation_language: 'Lena mag Märkte.', english: 'Lena likes markets.' }],
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('useConversationSummary', () => {
  it('fetches nothing while closed', () => {
    renderHook(() => useConversationSummary(57, false))

    expect(api.getConversationSummary).not.toHaveBeenCalled()
  })

  it('fetches when opened', async () => {
    vi.mocked(api.getConversationSummary).mockResolvedValue(ready)

    const { result } = renderHook(() => useConversationSummary(57, true))

    await waitFor(() => expect(result.current.summary).toEqual(ready))
    expect(api.getConversationSummary).toHaveBeenCalledWith(57)
  })

  it('fetches again when a new line has been added', async () => {
    vi.mocked(api.getConversationSummary).mockResolvedValue(ready)
    const { rerender } = renderHook(({ last }) => useConversationSummary(57, true, last), { initialProps: { last: 8 } })
    await waitFor(() => expect(api.getConversationSummary).toHaveBeenCalledTimes(1))

    rerender({ last: 9 })

    await waitFor(() => expect(api.getConversationSummary).toHaveBeenCalledTimes(2))
  })

  it('exposes the too-early answer', async () => {
    vi.mocked(api.getConversationSummary).mockResolvedValue({ status: 'too_early', message: 'Nothing yet.' })

    const { result } = renderHook(() => useConversationSummary(57, true))

    await waitFor(() => expect(result.current.summary?.status).toBe('too_early'))
  })

  it('exposes a failure and retries', async () => {
    vi.mocked(api.getConversationSummary)
      .mockRejectedValueOnce(new Error('The AI is not responding.'))
      .mockResolvedValueOnce(ready)
    const { result } = renderHook(() => useConversationSummary(57, true))
    await waitFor(() => expect(result.current.error).toBe('The AI is not responding.'))

    act(() => result.current.retry())

    await waitFor(() => expect(result.current.summary).toEqual(ready))
    expect(result.current.error).toBeNull()
  })

  describe('after a redo (012 FR-022)', () => {
    type Revision = number | null | undefined
    const renderAt = async (revision: Revision) => {
      vi.mocked(api.getConversationSummary).mockResolvedValue(ready)
      const hook = renderHook(
        (props: { revision: Revision }) => useConversationSummary(57, true, undefined, props.revision),
        { initialProps: { revision } },
      )
      await waitFor(() => expect(hook.result.current.summary).toEqual(ready))
      return hook
    }

    it('drops the old summary at once and asks nothing while the reply is on its way', async () => {
      const { result, rerender } = await renderAt(0)

      rerender({ revision: null })

      expect(result.current.summary).toBeNull()
      expect(result.current.isLoading).toBe(true)
      expect(api.getConversationSummary).toHaveBeenCalledTimes(1)
    })

    it('asks again for the new revision', async () => {
      const { result, rerender } = await renderAt(0)
      const rewritten = { ...ready, up_to_message_id: 12 }
      vi.mocked(api.getConversationSummary).mockResolvedValue(rewritten)

      rerender({ revision: 11 })

      expect(result.current.summary).toBeNull()
      await waitFor(() => expect(result.current.summary).toEqual(rewritten))
      expect(api.getConversationSummary).toHaveBeenCalledTimes(2)
    })

    it('does not show a summary that was asked for before the redo', async () => {
      let answerLate: (summary: api.ConversationSummary) => void = () => {}
      vi.mocked(api.getConversationSummary).mockReturnValueOnce(
        new Promise((resolve) => (answerLate = resolve)),
      )
      const { result, rerender } = renderHook(
        (props: { revision: Revision }) => useConversationSummary(57, true, undefined, props.revision),
        { initialProps: { revision: 0 as Revision } },
      )

      rerender({ revision: null })
      await act(async () => answerLate(ready))

      expect(result.current.summary).toBeNull()
    })

    it('keeps the summary on screen while a new line is asked about, as before', async () => {
      vi.mocked(api.getConversationSummary).mockResolvedValue(ready)
      const { result, rerender } = renderHook(({ last }) => useConversationSummary(57, true, last), { initialProps: { last: 8 } })
      await waitFor(() => expect(result.current.summary).toEqual(ready))
      vi.mocked(api.getConversationSummary).mockReturnValue(new Promise(() => {}))

      rerender({ last: 9 })

      expect(result.current.summary).toEqual(ready)
    })
  })
})
