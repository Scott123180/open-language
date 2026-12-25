import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../services/api'
import { EMPTY_BOX, withReturnedText } from '../../services/messageBox'
import type { AttemptOutcome, SendOutcome } from './sendOutcome'
import { useMessageBox } from './useMessageBox'

vi.mock('../../services/api')

const recorder = {
  startRecording: vi.fn(),
  stopRecording: vi.fn(),
  cancelRecording: vi.fn(),
  isRecording: false,
  error: null as string | null,
}
vi.mock('../useRecorder', () => ({ useRecorder: () => recorder }))

const ARRIVED = 'Your words are in the message box.'
const MISHEARD = 'This may have been misheard. Check it before you send.'
const NOT_UNDERSTOOD = 'Could not understand audio. Please speak clearly and try again.'

const heard = (text: string, confidence: number | null = 0.9): api.TranscriptionResult => ({
  text,
  detected_language: 'es',
  confidence,
  is_low_confidence: confidence !== null && confidence < 0.55,
})

const screenOf = () => ({
  languageCode: 'es',
  send: vi.fn<[api.LearnerTurn, SendOutcome], void>(),
  showError: vi.fn(),
  clearError: vi.fn(),
  announce: vi.fn(),
})

const renderBox = async () => {
  const chat = screenOf()
  const hook = renderHook(() => useMessageBox(chat))
  await act(async () => {})
  const record = async (transcription: api.TranscriptionResult) => {
    vi.mocked(api.transcribeAudio).mockResolvedValueOnce(transcription)
    await act(() => hook.result.current.stopRecording())
  }
  const outcome = (): SendOutcome => chat.send.mock.lastCall![1]
  return { chat, record, outcome, unmount: hook.unmount, box: () => hook.result.current }
}

describe('useMessageBox — recording', () => {
  it('tells the screen before it starts, so that nothing is playing', async () => {
    const beforeRecording = vi.fn()
    const { result } = renderHook(() => useMessageBox({ ...screenOf(), beforeRecording }))

    await act(() => result.current.startRecording())

    expect(beforeRecording).toHaveBeenCalledOnce()
    const [told] = beforeRecording.mock.invocationCallOrder
    expect(told).toBeLessThan(recorder.startRecording.mock.invocationCallOrder[0])
  })
})

const setReview = (isOn: boolean) =>
  vi
    .mocked(api.getSettings)
    .mockResolvedValue({ review_before_sending: isOn } as unknown as api.AppSettings)

beforeEach(() => {
  vi.resetAllMocks()
  recorder.error = null
  recorder.stopRecording.mockResolvedValue(new Blob(['audio']))
  setReview(true)
})

describe('useMessageBox — review on', () => {
  it('puts the heard words in the box and sends nothing', async () => {
    const { chat, record, box } = await renderBox()

    await record(heard('Quiero dos billetes'))

    expect(box().text).toBe('Quiero dos billetes')
    expect(box().hasAppText).toBe(true)
    expect(chat.send).not.toHaveBeenCalled()
  })

  it('asks for focus and announces the arrival', async () => {
    const { chat, record, box } = await renderBox()
    await record(heard('Hola'))

    expect(box().isFocusWanted).toBe(true)
    expect(chat.announce).toHaveBeenCalledWith(ARRIVED)
  })

  it('asks for focus once', async () => {
    const { record, box } = await renderBox()
    await record(heard('Hola'))

    act(() => box().markFocused())

    expect(box().isFocusWanted).toBe(false)
  })

  it('keeps typed text before the heard words', async () => {
    const { record, box } = await renderBox()
    act(() => box().setText('Hola,'))

    await record(heard('dos billetes'))

    expect(box().text).toBe('Hola, dos billetes')
  })

  it('transcribes in the language of the conversation', async () => {
    const { record } = await renderBox()

    await record(heard('Hola'))

    expect(api.transcribeAudio).toHaveBeenCalledWith(expect.any(Blob), 'es')
  })

  it('sends the text as it now reads, marked as reviewed speech', async () => {
    const { chat, record, box } = await renderBox()
    await record(heard('Quiero dos billones', 0.31))
    act(() => box().setText('Quiero dos billetes'))

    act(() => box().submit())

    expect(chat.send).toHaveBeenCalledTimes(1)
    expect(chat.send.mock.lastCall![0]).toEqual({
      content: 'Quiero dos billetes',
      inputSource: 'voice',
      transcriptionConfidence: 0.31,
      isReviewed: true,
    })
  })

  it('keeps a zero confidence', async () => {
    const { chat, record, box } = await renderBox()
    await record(heard('Gracias', 0))

    act(() => box().submit())

    expect(chat.send.mock.lastCall![0]).toHaveProperty('transcriptionConfidence', 0)
  })

  it('stays on when the setting cannot be read', async () => {
    vi.mocked(api.getSettings).mockRejectedValue(new Error('offline'))
    const { chat, record, box } = await renderBox()

    await record(heard('Hola'))

    expect(box().text).toBe('Hola')
    expect(chat.send).not.toHaveBeenCalled()
  })
})

describe('useMessageBox — sending from the box', () => {
  it('sends typed text as typed text', async () => {
    const { chat, box } = await renderBox()
    act(() => box().setText(' Hola '))

    act(() => box().submit())

    expect(chat.send.mock.lastCall![0]).toEqual({ content: 'Hola', inputSource: 'keyboard' })
  })

  it('sends nothing from an empty box', async () => {
    const { chat, box } = await renderBox()
    act(() => box().setText('  '))

    act(() => box().submit())

    expect(chat.send).not.toHaveBeenCalled()
  })

  it('takes away an old error', async () => {
    const { chat, box } = await renderBox()
    act(() => box().setText('Hola'))

    act(() => box().submit())

    expect(chat.clearError).toHaveBeenCalled()
  })

  it('empties the box only when the message is saved', async () => {
    const { box, outcome } = await renderBox()
    act(() => box().setText('Hola'))
    act(() => box().submit())
    expect(box().text).toBe('Hola')

    act(() => outcome().onSaved())

    expect(box().text).toBe('')
  })

  it('keeps the text and its note when the message is refused', async () => {
    const { record, box, outcome } = await renderBox()
    await record(heard('dos billones', 0.31))
    act(() => box().submit())

    act(() => outcome().onRefused())

    expect(box().text).toBe('dos billones')
    expect(box().isUnsure).toBe(true)
  })

  it('keeps only the words that were heard while the message was on its way', async () => {
    const { record, box, outcome } = await renderBox()
    act(() => box().setText('Hola'))
    act(() => box().submit())
    await record(heard('dos billetes'))

    act(() => outcome().onSaved())

    expect(box().text).toBe('dos billetes')
    expect(box().hasAppText).toBe(true)
  })
})

describe('useMessageBox — words that were returned (G9, R4)', () => {
  const returned = async () => {
    const chat = await renderBox()
    act(() => chat.box().put(withReturnedText(EMPTY_BOX, 'Quiero dos')))
    return chat
  }

  it('wait to be looked at like heard words, but are not unsure', async () => {
    const { box } = await returned()

    expect(box()).toMatchObject({ hasAppText: true, isUnsure: false })
  })

  it('still wait after an edit, as heard words do', async () => {
    const { box } = await returned()

    act(() => box().setText('Quiero dos billetes'))

    expect(box().hasAppText).toBe(true)
  })

  it('no longer wait once the learner has typed something else in their place', async () => {
    const { box } = await returned()

    act(() => box().setText(''))
    act(() => box().setText('Hola'))

    expect(box().hasAppText).toBe(false)
  })
})

describe('useMessageBox — the low-confidence note (FR-006)', () => {
  it('comes with unsure words and is announced with them', async () => {
    const { chat, record, box } = await renderBox()

    await record(heard('dos billones', 0.31))

    expect(box().isUnsure).toBe(true)
    expect(chat.announce).toHaveBeenCalledWith(`${ARRIVED} ${MISHEARD}`)
  })

  it('does not come with clear words', async () => {
    const { record, box } = await renderBox()

    await record(heard('dos billetes'))

    expect(box().isUnsure).toBe(false)
  })

  it('goes when the box is cleared', async () => {
    const { record, box } = await renderBox()
    await record(heard('dos billones', 0.31))

    act(() => box().setText(''))

    expect(box().isUnsure).toBe(false)
  })

  it('goes when clear words replace the unsure ones', async () => {
    const { record, box } = await renderBox()
    await record(heard('dos billones', 0.31))

    await record(heard('dos billetes'))

    expect(box().isUnsure).toBe(false)
    expect(box().text).toBe('dos billetes')
  })

  it('goes when the message is saved', async () => {
    const { record, box, outcome } = await renderBox()
    await record(heard('dos billones', 0.31))
    act(() => box().submit())

    act(() => outcome().onSaved())

    expect(box().isUnsure).toBe(false)
  })
})

describe('useMessageBox — when nothing can be used (FR-007)', () => {
  it('says so and leaves the box alone when no words were heard', async () => {
    const { chat, record, box } = await renderBox()
    act(() => box().setText('Hola,'))

    await record(heard('  '))

    expect(chat.showError).toHaveBeenCalledWith(NOT_UNDERSTOOD)
    expect(box().text).toBe('Hola,')
    expect(chat.send).not.toHaveBeenCalled()
  })

  it('shows why a transcription failed, and the learner can record again', async () => {
    const { chat, record, box } = await renderBox()
    await record(heard('dos billones'))
    vi.mocked(api.transcribeAudio).mockRejectedValueOnce(new Error('whisper crashed'))

    await act(() => box().stopRecording())

    expect(chat.showError).toHaveBeenCalledWith('whisper crashed')
    expect(box().text).toBe('dos billones')
    expect(box().isTranscribing).toBe(false)
  })

  it('takes away the old error when a recording starts', async () => {
    const { chat, box } = await renderBox()

    await act(() => box().startRecording())

    expect(chat.clearError).toHaveBeenCalled()
    expect(recorder.startRecording).toHaveBeenCalled()
  })
})

describe('useMessageBox — review off (FR-010)', () => {
  beforeEach(() => setReview(false))

  it('sends the heard words at once, without a review mark', async () => {
    const { chat, record, box } = await renderBox()

    await record(heard('Hola', 0.31))

    expect(chat.send.mock.lastCall![0]).toEqual({
      content: 'Hola',
      inputSource: 'voice',
      transcriptionConfidence: 0.31,
    })
    expect(box().text).toBe('')
    expect(chat.announce).not.toHaveBeenCalled()
  })

  it('sends them alone, and typed text stays, also after they are saved', async () => {
    const { chat, record, box, outcome } = await renderBox()
    act(() => box().setText('Hola,'))

    await record(heard('dos billetes'))
    expect(chat.send.mock.lastCall![0].content).toBe('dos billetes')
    expect(box().text).toBe('Hola,')

    act(() => outcome().onSaved())
    expect(box().text).toBe('Hola,')
  })

  it('puts the heard words in the box when they cannot be sent', async () => {
    const { record, box, outcome } = await renderBox()
    act(() => box().setText('Hola,'))
    await record(heard('dos billetes'))

    act(() => outcome().onRefused())

    expect(box().text).toBe('Hola, dos billetes')
  })

  it('removes returned heard words when the learner records again', async () => {
    const { chat, record, box, outcome } = await renderBox()
    await record(heard('dos billones'))
    act(() => outcome().onRefused())

    await record(heard('dos billetes'))

    expect(chat.send.mock.lastCall![0].content).toBe('dos billetes')
    expect(box().text).toBe('')
  })
})

describe('useMessageBox — dropping everything', () => {
  it('empties the box and stops the recording', async () => {
    const { record, box } = await renderBox()
    await record(heard('dos billones', 0.31))

    act(() => box().discard())

    expect(box().text).toBe('')
    expect(box().isUnsure).toBe(false)
    expect(box().isFocusWanted).toBe(false)
    expect(recorder.cancelRecording).toHaveBeenCalledTimes(1)
  })

  it.each([true, false])('drops words that are still being heard, with review %s', async (isOn) => {
    setReview(isOn)
    const { chat, box } = await renderBox()
    let finish: (result: api.TranscriptionResult) => void = () => {}
    vi.mocked(api.transcribeAudio).mockReturnValue(new Promise((resolve) => (finish = resolve)))
    let stopping: Promise<void> = Promise.resolve()
    act(() => {
      stopping = box().stopRecording()
    })
    await act(async () => {})

    act(() => box().discard())
    expect(box().isTranscribing).toBe(false)
    await act(async () => {
      finish(heard('Hola'))
      await stopping
    })

    expect(chat.send).not.toHaveBeenCalled()
    expect(box().text).toBe('')
  })
})

describe('useMessageBox — leaving and the microphone', () => {
  it('sends nothing when the learner left before the words were heard', async () => {
    setReview(false)
    const { chat, box, unmount } = await renderBox()
    let finish: (result: api.TranscriptionResult) => void = () => {}
    vi.mocked(api.transcribeAudio).mockReturnValue(new Promise((resolve) => (finish = resolve)))
    let stopping: Promise<void> = Promise.resolve()
    act(() => {
      stopping = box().stopRecording()
    })

    unmount()
    finish(heard('Hola'))
    await stopping

    expect(chat.send).not.toHaveBeenCalled()
  })

  it.each(['Permission denied', 'NotAllowedError'])(
    'knows that the microphone was denied from "%s"',
    async (error) => {
      recorder.error = error

      const { box } = await renderBox()

      expect(box().isMicrophoneDenied).toBe(true)
    }
  )

  it.each([null, 'Requested device not found'])(
    'does not take "%s" for a denied microphone',
    async (error) => {
      recorder.error = error

      const { box } = await renderBox()

      expect(box().isMicrophoneDenied).toBe(false)
    }
  )
})

describe('useMessageBox — words that left the box and come back (guided practice, 012 data-model §6)', () => {
  const attemptOutcome = (chat: { send: { mock: { lastCall?: unknown[] } } }) =>
    chat.send.mock.lastCall![1] as AttemptOutcome

  describe('after Send', () => {
    const sendHeard = async () => {
      const chat = await renderBox()
      act(() => chat.box().setText('Hola,'))
      await chat.record(heard('dos billetes', 0.31))
      const before = chat.box().contents
      act(() => chat.box().submit())
      act(() => attemptOutcome(chat.chat).onSaved())
      return { ...chat, before, outcome: attemptOutcome(chat.chat) }
    }

    it('puts the box back as it was at the send, with its note', async () => {
      const { box, before, outcome } = await sendHeard()
      expect(box().text).toBe('')

      act(() => outcome.onReturned())

      expect(box().contents).toEqual(before)
      expect(box().isUnsure).toBe(true)
    })

    it('empties the box again when the message had arrived after all', async () => {
      const { box, outcome } = await sendHeard()
      act(() => outcome.onReturned())

      act(() => outcome.onFound())

      expect(box().text).toBe('')
    })

    it('leaves the box alone when the learner has changed it since', async () => {
      const { box, outcome } = await sendHeard()
      act(() => outcome.onReturned())
      act(() => box().setText('Hola, tres billetes'))

      act(() => outcome.onFound())

      expect(box().text).toBe('Hola, tres billetes')
    })
  })

  describe('after a recording, with review off', () => {
    const speak = async () => {
      setReview(false)
      const chat = await renderBox()
      act(() => chat.box().setText('Hola,'))
      await chat.record(heard('dos billetes'))
      act(() => attemptOutcome(chat.chat).onSaved())
      return { ...chat, outcome: attemptOutcome(chat.chat) }
    }

    it('keeps the typed text, and adds the heard words when they come back', async () => {
      const { box, outcome } = await speak()
      expect(box().text).toBe('Hola,')

      act(() => outcome.onReturned())

      expect(box().text).toBe('Hola, dos billetes')
    })

    it('takes out only the heard words when they had arrived after all', async () => {
      const { box, outcome } = await speak()
      act(() => outcome.onReturned())

      act(() => outcome.onFound())

      expect(box().text).toBe('Hola,')
    })
  })
})
