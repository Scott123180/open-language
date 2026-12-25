import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { MessageBoxControl } from '../../hooks/chat/useMessageBox'
import { EMPTY_BOX } from '../../services/messageBox'
import Composer from './Composer'

const boxOf = (over: Partial<MessageBoxControl> = {}): MessageBoxControl => ({
  text: '',
  hasHeardText: false,
  isUnsure: false,
  isFocusWanted: false,
  markFocused: vi.fn(),
  discard: vi.fn(),
  discardSpeech: vi.fn(),
  contents: EMPTY_BOX,
  put: vi.fn(),
  requestFocus: vi.fn(),
  takeOut: vi.fn(),
  isRecording: false,
  isTranscribing: false,
  isMicrophoneDenied: false,
  setText: vi.fn(),
  submit: vi.fn(),
  startRecording: vi.fn(),
  stopRecording: vi.fn(),
  ...over,
})

const composer = (box: MessageBoxControl, over = {}) => (
  <Composer
    box={box}
    isOff={false}
    isAwaitingRetry={false}
    isHelperOpen={false}
    onToggleHelper={vi.fn()}
    {...over}
  />
)

const renderComposer = (box: Partial<MessageBoxControl> = {}, over = {}) => {
  const control = boxOf(box)
  return { box: control, ...render(composer(control, over)) }
}

const field = () => screen.getByRole('textbox', { name: 'Type a message' })
const sendButton = () => screen.getByRole('button', { name: 'Send message' })

describe('Composer — while recording (FR-012)', () => {
  it('has a red Stop button in place of the microphone', () => {
    const { box } = renderComposer({ isRecording: true })
    const stop = screen.getByRole('button', { name: 'Stop recording' })

    expect(stop.style.background).toBe('var(--color-error)')
    expect(screen.queryByRole('button', { name: 'Start recording' })).not.toBeInTheDocument()

    fireEvent.click(stop)
    expect(box.stopRecording).toHaveBeenCalledTimes(1)
  })

  it('has moving bars in place of the message box, and Send is off', () => {
    renderComposer({ isRecording: true, text: 'Hola,' })

    expect(screen.getByRole('status', { name: 'Recording' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(sendButton()).toBeDisabled()
  })
})

describe('Composer — the message box', () => {
  it('shows the waiting text and reports each edit', () => {
    const { box } = renderComposer({ text: 'dos billones' })
    expect(field()).toHaveValue('dos billones')

    fireEvent.change(field(), { target: { value: 'dos billetes' } })

    expect(box.setText).toHaveBeenCalledWith('dos billetes')
  })

  it('sends with Send', () => {
    const { box } = renderComposer({ text: 'Hola' })

    fireEvent.click(sendButton())

    expect(box.submit).toHaveBeenCalledTimes(1)
  })

  it('sends with Enter, and not with Shift and Enter', () => {
    const { box } = renderComposer({ text: 'Hola' })

    fireEvent.keyDown(field(), { key: 'Enter', shiftKey: true })
    expect(box.submit).not.toHaveBeenCalled()

    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(box.submit).toHaveBeenCalledTimes(1)
  })

  it('does not send while an Enter only accepts composed letters', () => {
    const { box } = renderComposer({ text: 'Hola' })

    fireEvent.keyDown(field(), { key: 'Enter', isComposing: true })

    expect(box.submit).not.toHaveBeenCalled()
  })

  it('has Send off while the box is empty', () => {
    renderComposer({ text: '  ' })

    expect(sendButton()).toBeDisabled()
  })

  it('is off while a reply arrives', () => {
    renderComposer({ text: 'Hola' }, { isOff: true })

    expect(field()).toBeDisabled()
    expect(sendButton()).toBeDisabled()
  })

  it('is off while speech is transcribed', () => {
    renderComposer({ text: 'Hola', isTranscribing: true })

    expect(field()).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Processing…' })).toBeDisabled()
  })

  it('asks for another try when a correction waits for one', () => {
    renderComposer({}, { isAwaitingRetry: true })

    expect(field()).toHaveAttribute('placeholder', 'Try again…')
  })
})

describe('Composer — focus (FR-003)', () => {
  it('takes focus when it is wanted, and says so', () => {
    const { box } = renderComposer({ isFocusWanted: true, text: 'Hola' })

    expect(field()).toHaveFocus()
    expect(box.markFocused).toHaveBeenCalledTimes(1)
  })

  it('waits until the box can take it', () => {
    const wanted = boxOf({ isFocusWanted: true, text: 'Hola' })
    const { rerender } = render(composer(wanted, { isOff: true }))
    expect(wanted.markFocused).not.toHaveBeenCalled()

    rerender(composer(wanted))

    expect(field()).toHaveFocus()
  })

  it('does not take focus that nobody asked for', () => {
    renderComposer({ text: 'Hola' })

    expect(field()).not.toHaveFocus()
  })
})

describe('Composer — the note, the microphone and the helper', () => {
  it('shows the low-confidence note, and Send still works', () => {
    renderComposer({ text: 'dos billones', isUnsure: true })

    expect(
      screen.getByText('This may have been misheard. Check it before you send.')
    ).toBeInTheDocument()
    expect(sendButton()).toBeEnabled()
  })

  it('shows no note for clear words', () => {
    renderComposer({ text: 'dos billetes' })

    expect(screen.queryByText(/misheard/)).not.toBeInTheDocument()
  })

  it('says so when the microphone was denied, and typing still works', () => {
    renderComposer({ isMicrophoneDenied: true })

    expect(
      screen.getByText('Microphone access was denied. You can still type your responses below.')
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start recording' })).not.toBeInTheDocument()
    expect(field()).toBeEnabled()
  })

  it('names the helper button by what it does next', () => {
    const { rerender } = renderComposer()
    expect(screen.getByRole('button', { name: 'Open expression helper' })).toBeInTheDocument()

    rerender(composer(boxOf(), { isHelperOpen: true }))

    expect(screen.getByRole('button', { name: 'Close expression helper' })).toBeInTheDocument()
  })
})

describe('Composer — redoing (012 FR-015)', () => {
  const REDOING = 'Redoing your last message'
  const MISHEARD = 'This may have been misheard. Check it before you send.'

  it('names the state, with Cancel', () => {
    const onCancel = vi.fn()
    renderComposer({ text: 'Hola' }, { redo: { onCancel } })

    expect(screen.getByText(REDOING)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('has no Cancel while the new version is on its way', () => {
    renderComposer({ text: 'Hola' }, { redo: {} })

    expect(screen.getByText(REDOING)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
  })

  it('shows the note about unsure words as well', () => {
    renderComposer({ text: 'Hola', isUnsure: true }, { redo: { onCancel: vi.fn() } })

    expect(screen.getByText(REDOING)).toBeInTheDocument()
    expect(screen.getByText(MISHEARD)).toBeInTheDocument()
  })

  it('stays named while recording, without the note about the old words', () => {
    const box = { isRecording: true, isUnsure: true }
    renderComposer(box, { redo: { onCancel: vi.fn() } })

    expect(screen.getByText(REDOING)).toBeInTheDocument()
    expect(screen.queryByText(MISHEARD)).not.toBeInTheDocument()
  })
})

describe('Composer — parts that are off by themselves (guided practice, 012 FR-040)', () => {
  it('turns the microphone off with the box when nothing can be said', () => {
    const { box } = renderComposer({ text: 'Hola' }, { isOff: true, isMicrophoneOff: true })
    const microphone = screen.getByRole('button', { name: 'Start recording' })

    expect(microphone).toBeDisabled()
    expect(field()).toBeDisabled()
    fireEvent.click(microphone)
    expect(box.startRecording).not.toHaveBeenCalled()
  })

  it('keeps the microphone on where only the box is off', () => {
    renderComposer({}, { isOff: true })

    expect(screen.getByRole('button', { name: 'Start recording' })).toBeEnabled()
  })

  it('turns only Send off while it is not known what was sent', () => {
    renderComposer({ text: 'Hola' }, { isSendOff: true })

    expect(sendButton()).toBeDisabled()
    expect(field()).toBeEnabled()
  })
})
