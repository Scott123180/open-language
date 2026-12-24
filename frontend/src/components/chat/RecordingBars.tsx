import type { CSSProperties } from 'react'

const BAR_COUNT = 14
/** Spreads the starts over one movement, so the bars do not move together. */
const delayOf = (index: number) => `${(index * 97) % 700}ms`

const rowStyle: CSSProperties = {
  display: 'flex',
  flex: 1,
  alignItems: 'center',
  justifyContent: 'center',
  gap: 'var(--space-1)',
  height: '44px',
}
const barStyle: CSSProperties = {
  width: '4px',
  height: '26px',
  borderRadius: '2px',
  background: 'var(--color-error)',
  transform: 'scaleY(0.35)',
}

/** Takes the place of the message box while the learner speaks (012 FR-012). */
export default function RecordingBars() {
  return (
    <div role="status" aria-label="Recording" style={rowStyle}>
      {Array.from({ length: BAR_COUNT }, (_, index) => (
        <span
          key={index}
          className="motion-wave"
          style={{ ...barStyle, animationDelay: delayOf(index) }}
        />
      ))}
    </div>
  )
}
