import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import StartChoices from './StartChoices'

const renderChoices = (over = {}) => {
  const onStart = vi.fn()
  render(<StartChoices onStart={onStart} isOff={false} starting={null} {...over} />)
  return { onStart }
}

const button = (name: string) => screen.getByRole('button', { name })

describe('StartChoices', () => {
  it('starts either kind with one press', () => {
    const { onStart } = renderChoices()

    fireEvent.click(button('Guided practice'))
    expect(onStart).toHaveBeenLastCalledWith('guided')
    fireEvent.click(button('Start Chat'))
    expect(onStart).toHaveBeenLastCalledWith('roleplay')
  })

  it('says what guided practice is', () => {
    renderChoices()

    const text = 'Guided practice tells you what to say. You work out how.'
    expect(screen.getByText(text)).toBeInTheDocument()
    expect(button('Guided practice')).toHaveAccessibleDescription(text)
  })

  it('fills only Start Chat', () => {
    renderChoices()

    expect(button('Start Chat').style.background).toBe('var(--color-primary)')
    expect(button('Guided practice').style.background).not.toBe('var(--color-primary)')
  })

  it('turns both off, and says which one is starting', () => {
    renderChoices({ starting: 'guided' })

    expect(button('Starting…')).toBeDisabled()
    expect(button('Start Chat')).toBeDisabled()
  })

  it('turns both off when there is nothing to start', () => {
    renderChoices({ isOff: true })

    expect(button('Guided practice')).toBeDisabled()
    expect(button('Start Chat')).toBeDisabled()
  })
})
