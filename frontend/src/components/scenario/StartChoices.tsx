import { useId, type CSSProperties } from 'react'

export type ConversationKind = 'roleplay' | 'guided'

interface StartChoicesProps {
  onStart: (kind: ConversationKind) => void
  /** There is nothing to start yet. */
  isOff: boolean
  /** The one that is on its way, if any. */
  starting: ConversationKind | null
}

const pairStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: '10px',
}
const buttonStyle: CSSProperties = {
  padding: '10px var(--space-2)',
  background: 'transparent',
  color: 'var(--color-text)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  fontWeight: 'var(--weight-medium)',
}
const primaryStyle: CSSProperties = {
  ...buttonStyle,
  background: 'var(--color-primary)',
  color: 'var(--color-text-on-primary)',
  borderColor: 'transparent',
  fontWeight: 'var(--weight-semibold)',
}
const offStyle: CSSProperties = { opacity: 0.6, cursor: 'not-allowed' }
const explanationStyle: CSSProperties = {
  color: 'var(--color-text-muted)',
  fontSize: 'var(--text-sm)',
}

/** The two ways to practise a scenario. Only Start Chat is filled (012 FR-029, FR-030). */
export default function StartChoices(props: StartChoicesProps) {
  const explanationId = useId()
  return (
    <>
      <div style={pairStyle}>
        <StartButton
          {...props}
          kind="guided"
          label="Guided practice"
          describedBy={explanationId}
          style={buttonStyle}
        />
        <StartButton {...props} kind="roleplay" label="Start Chat" style={primaryStyle} />
      </div>
      <p id={explanationId} style={explanationStyle}>
        Guided practice tells you what to say. You work out how.
      </p>
    </>
  )
}

interface StartButtonProps extends StartChoicesProps {
  kind: ConversationKind
  label: string
  describedBy?: string
  style: CSSProperties
}

function StartButton({ kind, label, describedBy, style, ...choices }: StartButtonProps) {
  const { onStart, isOff, starting } = choices
  const isDisabled = isOff || starting !== null
  return (
    <button
      type="button"
      onClick={() => onStart(kind)}
      disabled={isDisabled}
      aria-describedby={describedBy}
      style={isDisabled ? { ...style, ...offStyle } : style}
    >
      {starting === kind ? 'Starting…' : label}
    </button>
  )
}
