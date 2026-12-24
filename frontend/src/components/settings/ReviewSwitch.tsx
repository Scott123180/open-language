import type { CSSProperties } from 'react'
import { hintStyle, labelStyle } from './settingsStyles'

interface ReviewSwitchProps {
  isOn: boolean
  onChange: (isOn: boolean) => void
}

const SWITCH_ID = 'review-before-sending'
const EXPLANATION_ID = 'review-before-sending-explanation'

const cardStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-2)',
  padding: 'var(--space-3) var(--space-4)',
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-lg)',
  boxShadow: 'var(--shadow-sm)',
}
const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 'var(--space-4)',
}
/** The button is as tall as a touch target; the track inside it is what shows. */
const buttonStyle: CSSProperties = {
  display: 'flex',
  flexShrink: 0,
  alignItems: 'center',
  width: '48px',
  padding: 0,
  background: 'none',
}
const trackStyle = (isOn: boolean): CSSProperties => ({
  width: '48px',
  height: '28px',
  padding: '3px',
  borderRadius: 'var(--radius-full)',
  background: isOn ? 'var(--color-primary)' : 'var(--color-text-muted)',
  transition: 'background var(--transition-base)',
})
const knobStyle = (isOn: boolean): CSSProperties => ({
  display: 'block',
  width: '22px',
  height: '22px',
  borderRadius: 'var(--radius-full)',
  background: 'var(--color-surface)',
  transform: isOn ? 'translateX(20px)' : 'none',
  transition: 'transform var(--transition-base)',
})

/** Whether speech waits in the message box until the learner sends it (012 FR-009). */
export default function ReviewSwitch({ isOn, onChange }: ReviewSwitchProps) {
  return (
    <div style={cardStyle}>
      <div style={rowStyle}>
        <label htmlFor={SWITCH_ID} style={labelStyle}>
          Review before sending
        </label>
        <SwitchButton isOn={isOn} onChange={onChange} />
      </div>
      <p id={EXPLANATION_ID} style={hintStyle}>
        See and fix what was heard before it is sent. When this is off, speech is sent as soon as
        you stop recording.
      </p>
    </div>
  )
}

function SwitchButton({ isOn, onChange }: ReviewSwitchProps) {
  return (
    <button
      id={SWITCH_ID}
      type="button"
      role="switch"
      aria-checked={isOn}
      aria-describedby={EXPLANATION_ID}
      onClick={() => onChange(!isOn)}
      style={buttonStyle}
    >
      <span style={trackStyle(isOn)}>
        <span style={knobStyle(isOn)} />
      </span>
    </button>
  )
}
