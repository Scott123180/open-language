import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useRecorder } from './useRecorder'

const mockStop = vi.fn()
const mockStart = vi.fn()
const mockGetTracks = vi.fn(() => [{ stop: vi.fn() }])

const mockMediaRecorder = {
  start: mockStart,
  stop: mockStop,
  ondataavailable: null as unknown,
  onstop: null as unknown,
  state: 'inactive' as string,
}

vi.stubGlobal('MediaRecorder', Object.assign(vi.fn(() => mockMediaRecorder), {
  isTypeSupported: vi.fn(() => false),
}))

vi.stubGlobal('navigator', {
  mediaDevices: {
    getUserMedia: vi.fn().mockResolvedValue({
      getTracks: mockGetTracks,
    }),
  },
})

describe('useRecorder', () => {
  beforeEach(() => {
    mockStart.mockClear()
    mockStop.mockClear()
    mockGetTracks.mockClear()
    ;(navigator.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>).mockClear()
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('isRecording is false initially', () => {
    const { result } = renderHook(() => useRecorder())
    expect(result.current.isRecording).toBe(false)
  })

  it('startRecording calls navigator.mediaDevices.getUserMedia with { audio: true }', async () => {
    const { result } = renderHook(() => useRecorder())
    await act(async () => {
      await result.current.startRecording()
    })
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({ audio: true })
  })

  it('startRecording calls MediaRecorder.start()', async () => {
    const { result } = renderHook(() => useRecorder())
    await act(async () => {
      await result.current.startRecording()
    })
    expect(mockStart).toHaveBeenCalledWith(100)
  })

  it('isRecording is true after startRecording', async () => {
    const { result } = renderHook(() => useRecorder())
    await act(async () => {
      await result.current.startRecording()
    })
    expect(result.current.isRecording).toBe(true)
  })

  it('stopRecording calls mediaRecorder.stop()', async () => {
    const { result } = renderHook(() => useRecorder())
    await act(async () => {
      await result.current.startRecording()
    })
    act(() => {
      result.current.stopRecording()
    })
    expect(mockStop).toHaveBeenCalledTimes(1)
  })

  it('isRecording becomes false after onstop fires', async () => {
    const { result } = renderHook(() => useRecorder())
    await act(async () => {
      await result.current.startRecording()
    })
    let blobResult: Blob | undefined
    act(() => {
      result.current.stopRecording().then((b) => { blobResult = b })
    })
    await act(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const onstop = mockMediaRecorder.onstop as any
      onstop?.()
    })
    expect(result.current.isRecording).toBe(false)
    expect(blobResult).toBeInstanceOf(Blob)
  })

  it('lets go of the microphone when the learner leaves while recording', async () => {
    const stopTrack = vi.fn()
    mockGetTracks.mockReturnValueOnce([{ stop: stopTrack }])
    const { result, unmount } = renderHook(() => useRecorder())
    await act(async () => {
      await result.current.startRecording()
    })

    unmount()

    expect(stopTrack).toHaveBeenCalledTimes(1)
  })

  /** A permission prompt that the learner answers when the test says so. */
  const openPrompt = () => {
    const stopTrack = vi.fn()
    let allow: () => void = () => {}
    vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValueOnce(
      new Promise((resolve) => {
        allow = () => resolve({ getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream)
      })
    )
    return { stopTrack, allow: () => allow() }
  }

  it('lets go of a microphone that was allowed after the learner left', async () => {
    const prompt = openPrompt()
    const { result, unmount } = renderHook(() => useRecorder())
    const starting = result.current.startRecording()

    unmount()
    prompt.allow()
    await starting

    expect(prompt.stopTrack).toHaveBeenCalledTimes(1)
    expect(mockStart).not.toHaveBeenCalled()
  })

  it('does not start when the recording was cancelled while the prompt was open', async () => {
    const prompt = openPrompt()
    const { result } = renderHook(() => useRecorder())
    let starting: Promise<void> = Promise.resolve()
    act(() => {
      starting = result.current.startRecording()
    })

    act(() => result.current.cancelRecording())
    await act(async () => {
      prompt.allow()
      await starting
    })

    expect(prompt.stopTrack).toHaveBeenCalledTimes(1)
    expect(result.current.isRecording).toBe(false)
  })

  it('cancelling a recording lets go of the microphone', async () => {
    const stopTrack = vi.fn()
    mockGetTracks.mockReturnValueOnce([{ stop: stopTrack }])
    const { result } = renderHook(() => useRecorder())
    await act(async () => {
      await result.current.startRecording()
    })

    act(() => result.current.cancelRecording())

    expect(stopTrack).toHaveBeenCalledTimes(1)
    expect(result.current.isRecording).toBe(false)
  })
})
