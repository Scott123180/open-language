import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { MessageBoxControl } from '../../hooks/chat/useMessageBox'
import Composer from './Composer'

const boxOf = (over: Partial<MessageBoxControl> = {}): MessageBoxControl => ({
  text: '',
  hasHeardText: false,
  isUnsure: false,
  focusRequest: 0,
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
  it('takes focus when it is asked to', () => {
    const { rerender } = renderComposer()
    expect(field()).not.toHaveFocus()

    rerender(composer(boxOf({ focusRequest: 1, text: 'Hola' })))

    expect(field()).toHaveFocus()
  })

  it('waits until the box can take it', () => {
    const { rerender } = renderComposer()
    rerender(composer(boxOf({ focusRequest: 1, text: 'Hola' }), { isOff: true }))

    rerender(composer(boxOf({ focusRequest: 1, text: 'Hola' })))

    expect(field()).toHaveFocus()
  })

  it('does not take focus again for the same request', () => {
    const { rerender } = renderComposer()
    rerender(composer(boxOf({ focusRequest: 1 })))
    field().blur()

    rerender(composer(boxOf({ focusRequest: 1 }), { isOff: true }))
    rerender(composer(boxOf({ focusRequest: 1 })))

    expect(field()).not.toHaveFocus()
  })
})

describe('Composer — focus after a recording that brought nothing (FR-007)', () => {
  it('does not take focus for the words that came before it', () => {
    const { rerender } = renderComposer()
    rerender(composer(boxOf({ focusRequest: 1 })))

    rerender(composer(boxOf({ focusRequest: 1, isRecording: true })))
    rerender(composer(boxOf({ focusRequest: 1 })))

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
