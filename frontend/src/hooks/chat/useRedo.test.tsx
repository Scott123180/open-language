import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../services/api'
import type { SendOutcome } from './sendOutcome'
import { useRedo, type RedoOutcome } from './useRedo'

vi.mock('../../services/api')

const recorder = {
  startRecording: vi.fn(),
  stopRecording: vi.fn(),
  cancelRecording: vi.fn(),
  isRecording: false,
  error: null,
}
vi.mock('../useRecorder', () => ({ useRecorder: () => recorder }))

const SAID = { id: 8, content: 'Quiero dos billones' }

const heard = (text: string, confidence = 0.9): api.TranscriptionResult => ({
  text,
  detected_language: 'es',
  confidence,
  is_low_confidence: confidence < 0.55,
})

const setReview = (isOn: boolean) =>
  vi
    .mocked(api.getSettings)
    .mockResolvedValue({ review_before_sending: isOn } as unknown as api.AppSettings)

const renderRedo = async () => {
  const chat = {
    languageCode: 'es',
    latest: SAID,
    send: vi.fn<[api.LearnerTurn, SendOutcome], void>(),
    replace: vi.fn<[api.LearnerTurn, number, RedoOutcome], void>(),
    findOut: vi.fn<[number, RedoOutcome], void>(),
    findOutQuietly: vi.fn<[number, () => void], void>(),
    showError: vi.fn(),
    clearError: vi.fn(),
    announce: vi.fn(),
  }
  const { result } = renderHook(() => useRedo(chat))
  await act(async () => {})
  const record = async (transcription: api.TranscriptionResult) => {
    vi.mocked(api.transcribeAudio).mockResolvedValueOnce(transcription)
    await act(() => result.current.box.stopRecording())
  }
  return {
    ...{ chat, record },
    box: () => result.current.box,
    redo: () => result.current.redo,
    open: () => act(() => result.current.redo.open()),
    cancel: () => act(() => result.current.redo.cancel()),
    type: (text: string) => act(() => result.current.box.setText(text)),
    submit: () => act(() => result.current.box.submit()),
    /** What became of the new version that was sent last. */
    settle: (report: (outcome: RedoOutcome) => void) =>
      act(() => report(chat.replace.mock.lastCall![2])),
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  recorder.stopRecording.mockResolvedValue(new Blob(['audio']))
  setReview(true)
})

describe('useRedo — opening and Cancel (012 FR-015, FR-017)', () => {
  it('puts the message in the box, asks for focus and announces it', async () => {
    const { redo, box, open, chat } = await renderRedo()

    open()

    expect(redo().isOpen).toBe(true)
    expect(box().text).toBe(SAID.content)
    expect(box().isFocusWanted).toBe(true)
    expect(chat.announce).toHaveBeenCalledWith('Redoing your last message')
  })

  it('brings back the unsent text on Cancel, with its join and its note', async () => {
    const { redo, box, open, cancel, type, record } = await renderRedo()
    type('Hola,')
    await record(heard('dos billones', 0.31))
    open()
    type('something else')

    cancel()

    expect(redo().isOpen).toBe(false)
    expect(redo().isButtonFocusWanted).toBe(true)
    expect(box().text).toBe('Hola, dos billones')
    expect(box().isUnsure).toBe(true)
    await record(heard('tres'))
    expect(box().text).toBe('Hola, tres')
  })

  it('drops a recording on Cancel, and a message about the new version', async () => {
    const { open, cancel, chat } = await renderRedo()
    open()

    cancel()

    expect(recorder.cancelRecording).toHaveBeenCalled()
    expect(chat.clearError).toHaveBeenCalled()
  })

  it('replaces all of the returned text with a new recording', async () => {
    const { box, open, record } = await renderRedo()
    open()

    await record(heard('Quiero dos billetes'))

    expect(box().text).toBe('Quiero dos billetes')
  })
})

describe('useRedo — sending the new version (012 FR-018, FR-019, FR-025)', () => {
  it('sends an ordinary message while no redo is open', async () => {
    const { chat, type, submit } = await renderRedo()
    type('Hola')

    submit()

    expect(chat.send).toHaveBeenCalledTimes(1)
    expect(chat.replace).not.toHaveBeenCalled()
  })

  it('sends it in place of the old message, and says that it is on its way', async () => {
    const { chat, redo, open, type, submit } = await renderRedo()
    open()
    type('Quiero dos billetes')

    submit()

    expect(chat.send).not.toHaveBeenCalled()
    expect(chat.replace).toHaveBeenCalledWith(
      { content: 'Quiero dos billetes', inputSource: 'keyboard' },
      SAID.id,
      expect.anything()
    )
    expect(redo().isSending).toBe(true)
  })

  it('closes once it is saved, and drops the text that was set aside', async () => {
    const { redo, box, open, type, submit, settle } = await renderRedo()
    type('Hola,')
    open()
    submit()

    settle((outcome) => outcome.onSaved())

    expect(redo().isOpen).toBe(false)
    expect(redo().isButtonFocusWanted).toBe(false)
    expect(box().text).toBe('')
  })

  it('keeps everything when it is refused, and Cancel still works', async () => {
    const { redo, box, open, cancel, type, submit, settle } = await renderRedo()
    type('Hola,')
    open()
    type('Quiero dos billetes')
    submit()

    settle((outcome) => outcome.onRefused())

    expect(redo().isOpen).toBe(true)
    expect(redo().isSending).toBe(false)
    expect(box().text).toBe('Quiero dos billetes')
    cancel()
    expect(box().text).toBe('Hola,')
  })

  it('with review off, a recording is the new version, and is kept when refused', async () => {
    setReview(false)
    const { chat, box, open, record, settle } = await renderRedo()
    open()

    await record(heard('Quiero dos billetes'))
    expect(chat.replace.mock.lastCall![0]).toMatchObject({ content: 'Quiero dos billetes' })
    settle((outcome) => outcome.onRefused())

    expect(box().text).toBe('Quiero dos billetes')
  })
})

describe('useRedo — a second recording while the new version is on its way', () => {
  it('waits in the box, and does not bring Cancel back', async () => {
    setReview(false)
    const { chat, redo, box, open, record } = await renderRedo()
    open()
    await record(heard('Quiero dos billetes'))

    await record(heard('y un café'))

    expect(chat.replace).toHaveBeenCalledTimes(1)
    expect(redo().isSending).toBe(true)
    expect(box().text).toBe('y un café')
  })

  it('brings Cancel back once the first request has ended', async () => {
    setReview(false)
    const { redo, open, record, settle } = await renderRedo()
    open()
    await record(heard('Quiero dos billetes'))
    await record(heard('y un café'))

    settle((outcome) => outcome.onRefused())

    expect(redo().isSending).toBe(false)
  })
})

describe('useRedo — not known whether it was saved (012 ui-state §3)', () => {
  const loseConnection = (outcome: RedoOutcome) => {
    outcome.onRefused()
    outcome.onUnknown()
  }

  const renderLost = async () => {
    const hook = await renderRedo()
    hook.open()
    hook.type('Quiero dos billetes')
    hook.submit()
    hook.settle(loseConnection)
    return {
      ...hook,
      findOut: (report: (outcome: RedoOutcome) => void) => {
        act(() => hook.redo().checkAgain?.())
        act(() => report(hook.chat.findOut.mock.lastCall![1]))
      },
    }
  }

  it('offers to look again only then', async () => {
    const { redo, open } = await renderRedo()
    open()
    expect(redo().checkAgain).toBeNull()

    expect((await renderLost()).redo().checkAgain).not.toBeNull()
  })

  it('closes and takes the text away when it turns out to be saved', async () => {
    const { redo, box, chat, findOut } = await renderLost()

    findOut((outcome) => outcome.onSaved())

    expect(chat.findOut.mock.lastCall![0]).toBe(SAID.id)
    expect(redo().isOpen).toBe(false)
    expect(box().text).toBe('')
  })

  it('leaves text that the learner has changed since', async () => {
    const { box, type, findOut } = await renderLost()
    type('Quiero tres billetes')

    findOut((outcome) => outcome.onSaved())

    expect(box().text).toBe('Quiero tres billetes')
  })

  it('keeps the redo, without looking again, when it was not saved', async () => {
    const { redo, box, findOut } = await renderLost()

    findOut((outcome) => outcome.onRefused())

    expect(redo().isOpen).toBe(true)
    expect(redo().checkAgain).toBeNull()
    expect(box().text).toBe('Quiero dos billetes')
  })

  it('looks again on Cancel, and drops the text set aside if it was saved', async () => {
    const hook = await renderRedo()
    hook.type('Hola,')
    hook.open()
    hook.submit()
    hook.settle(loseConnection)

    hook.cancel()

    expect(hook.redo().isOpen).toBe(false)
    expect(hook.box().text).toBe('Hola,')
    const [replacedId, onSaved] = hook.chat.findOutQuietly.mock.lastCall!
    expect(replacedId).toBe(SAID.id)
    act(() => onSaved())
    expect(hook.box().text).toBe('')
  })

  it('looks nothing up on an ordinary Cancel', async () => {
    const { chat, open, cancel } = await renderRedo()
    open()

    cancel()

    expect(chat.findOutQuietly).not.toHaveBeenCalled()
  })

  it('can look once more when there is still no answer', async () => {
    const { redo, findOut } = await renderLost()

    findOut(loseConnection)

    expect(redo().isSending).toBe(false)
    expect(redo().checkAgain).not.toBeNull()
  })
})
