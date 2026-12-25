import type { CSSProperties } from 'react'
import type { HintOffer } from '../../services/guidedHints'
import type { SwapOffer } from '../../services/guidedSwap'

interface HelpButtonsProps {
  hint: HintOffer
  /** Null when it is not offered. */
  swap: SwapOffer | null
  onOpenHint: () => void
  onSwap: () => void
}

const rowStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  flexShrink: 0,
  justifyContent: 'space-between',
  gap: '0 var(--space-2)',
}
const hintStyle: CSSProperties = {
  padding: '0 var(--space-1)',
  background: 'none',
  border: 'none',
  color: 'var(--color-text)',
  fontSize: '15px',
  fontWeight: 'var(--weight-semibold)',
}
const swapStyle: CSSProperties = {
  ...hintStyle,
  marginLeft: 'auto',
  color: 'var(--color-text-muted)',
  fontWeight: 'var(--weight-medium)',
}

/** Two ways on for a learner who does not know what to say (012 FR-043, FR-046). */
export default function HelpButtons({ hint, swap, onOpenHint, onSwap }: HelpButtonsProps) {
  if (!hint.label && !swap) return null
  return (
    <div style={rowStyle}>
      {hint.label && (
        <HelpButton label={hint.label} isOff={hint.isOff} onPress={onOpenHint} style={hintStyle} />
      )}
      {swap && (
        <HelpButton label="Something else" isOff={swap.isOff} onPress={onSwap} style={swapStyle} />
      )}
    </div>
  )
}

interface HelpButtonProps {
  label: string
  isOff: boolean
  onPress: () => void
  style: CSSProperties
}

/** Not `disabled` when it is off: that would take focus away from it. */
function HelpButton({ label, isOff, onPress, style }: HelpButtonProps) {
  return (
    <button
      type="button"
      aria-disabled={isOff}
      onClick={isOff ? undefined : onPress}
      style={isOff ? { ...style, opacity: 0.5, cursor: 'not-allowed' } : style}
    >
      {label}
    </button>
  )
}
