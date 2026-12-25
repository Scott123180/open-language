import { useState, type CSSProperties } from 'react'
import { useStartConversation } from '../../hooks/home/useStartConversation'
import StartChoices from '../scenario/StartChoices'

interface CustomScenarioSectionProps {
  /** Null takes the last message away. */
  showError: (message: string | null) => void
}

const PLACEHOLDER =
  'e.g. You are a barista at a busy coffee shop. The customer wants a complicated order and you are slightly impatient.'

const sectionStyle: CSSProperties = { maxWidth: 'var(--width-content)', width: '100%' }
const toggleStyle: CSSProperties = {
  background: 'none',
  border: 'none',
  color: 'var(--color-text-muted)',
  cursor: 'pointer',
  fontSize: '0.875rem',
  padding: '4px 0',
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  minHeight: 'unset',
  minWidth: 'unset',
  fontWeight: 500,
  width: '100%',
}
const boxStyle: CSSProperties = {
  width: '18px',
  height: '18px',
  border: '1.5px solid var(--color-border)',
  borderRadius: 'var(--radius-sm)',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
}
const panelStyle: CSSProperties = {
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-lg)',
  boxShadow: 'var(--shadow-sm)',
  padding: '20px',
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
  marginTop: '8px',
}
const labelStyle: CSSProperties = { fontSize: '0.85rem', color: 'var(--color-text-muted)' }
const promptStyle: CSSProperties = {
  width: '100%',
  padding: '10px',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  background: 'var(--color-bg)',
  color: 'var(--color-text)',
  fontSize: '0.9rem',
  lineHeight: 1.5,
  resize: 'vertical',
}

/** The learner's own scenario, with the same two ways to practise it. */
export default function CustomScenarioSection({ showError }: CustomScenarioSectionProps) {
  const [isExpanded, setIsExpanded] = useState(false)
  // Kept here, so closing the panel loses no text.
  const [prompt, setPrompt] = useState('')
  const startOf = useStartConversation(showError)
  const scene = prompt.trim()
  return (
    <div style={sectionStyle}>
      <Toggle isExpanded={isExpanded} onToggle={() => setIsExpanded((isOpen) => !isOpen)} />
      {isExpanded && (
        <div style={panelStyle}>
          <PromptField prompt={prompt} onChange={setPrompt} />
          <StartChoices {...startOf(null, scene)} isOff={!scene} />
        </div>
      )}
    </div>
  )
}

function Toggle({ isExpanded, onToggle }: { isExpanded: boolean; onToggle: () => void }) {
  return (
    <button onClick={onToggle} aria-expanded={isExpanded} style={toggleStyle}>
      <span aria-hidden="true" style={boxStyle}>
        <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1.5">
          {!isExpanded && <line x1="5" y1="0" x2="5" y2="10" strokeLinecap="round" />}
          <line x1="0" y1="5" x2="10" y2="5" strokeLinecap="round" />
        </svg>
      </span>
      Write your own scenario
    </button>
  )
}

function PromptField({ prompt, onChange }: { prompt: string; onChange: (text: string) => void }) {
  return (
    <>
      <label htmlFor="custom-prompt" style={labelStyle}>
        Describe the situation and who the AI should play
      </label>
      <textarea
        id="custom-prompt"
        value={prompt}
        onChange={(e) => onChange(e.target.value)}
        placeholder={PLACEHOLDER}
        rows={4}
        style={promptStyle}
      />
    </>
  )
}
