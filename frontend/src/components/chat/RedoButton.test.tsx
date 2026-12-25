import { createRef } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import RedoButton from './RedoButton'

const renderButton = (isFocusWanted = false) => {
  const buttonRef = createRef<HTMLButtonElement>()
  const props = { buttonRef, onRedo: vi.fn(), markFocused: vi.fn(), isFocusWanted }
  render(<RedoButton {...props} />)
  return { ...props, button: screen.getByRole('button', { name: 'Redo' }) }
}

describe('RedoButton (012 FR-013)', () => {
  it('starts the redo', () => {
    const { button, onRedo } = renderButton()

    fireEvent.click(button)

    expect(onRedo).toHaveBeenCalledTimes(1)
    expect(button).not.toHaveFocus()
  })

  it('takes focus after a Cancel, and says so', () => {
    const { button, markFocused } = renderButton(true)

    expect(button).toHaveFocus()
    expect(markFocused).toHaveBeenCalledTimes(1)
  })
})
