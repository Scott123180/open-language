import type { CSSProperties } from 'react'
import { useCurrentScenario, type CurrentScenario } from '../../hooks/home/useCurrentScenario'
import { useStartConversation } from '../../hooks/home/useStartConversation'
import ScenarioCard from '../scenario/ScenarioCard'
import StartChoices from '../scenario/StartChoices'

interface ScenarioSectionProps {
  /** Null takes the last message away. */
  showError: (message: string | null) => void
}

const sectionStyle: CSSProperties = { maxWidth: 'var(--width-content)', width: '100%' }
const headStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  minHeight: '44px',
  marginBottom: '10px',
}
const labelStyle: CSSProperties = {
  fontSize: 'var(--text-sm)',
  fontWeight: 'var(--weight-semibold)',
  color: 'var(--color-text-muted)',
}
const loadingStyle: CSSProperties = { color: 'var(--color-text-muted)', fontSize: '0.9rem' }
const refreshStyle: CSSProperties = {
  padding: '8px 16px',
  background: 'none',
  color: 'var(--color-text)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
}
const refreshingStyle: CSSProperties = { ...refreshStyle, opacity: 0.6, cursor: 'not-allowed' }

/** Today's scenario, another one, and the two ways to practise it. */
export default function ScenarioSection({ showError }: ScenarioSectionProps) {
  const current = useCurrentScenario(showError)
  const startOf = useStartConversation(showError)
  const { scenario, isRefreshing } = current
  return (
    <div style={sectionStyle}>
      <Heading {...current} />
      {scenario && (
        <ScenarioCard {...scenario}>
          <StartChoices {...startOf(scenario.id)} isOff={isRefreshing} />
        </ScenarioCard>
      )}
    </div>
  )
}

function Heading(current: CurrentScenario) {
  return (
    <>
      <div style={headStyle}>
        <p style={labelStyle}>Today's scenario</p>
        {current.scenario && <Refresh {...current} />}
      </div>
      {current.isLoading && (
        <p aria-live="polite" style={loadingStyle}>
          Loading scenario…
        </p>
      )}
    </>
  )
}

function Refresh({ isRefreshing, refresh }: Pick<CurrentScenario, 'isRefreshing' | 'refresh'>) {
  return (
    <button
      type="button"
      onClick={() => void refresh()}
      disabled={isRefreshing}
      aria-label="Refresh scenario"
      style={isRefreshing ? refreshingStyle : refreshStyle}
    >
      {isRefreshing ? 'Loading…' : 'Refresh'}
    </button>
  )
}
