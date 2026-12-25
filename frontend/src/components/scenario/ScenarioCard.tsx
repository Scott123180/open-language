import type { CSSProperties, ReactNode } from 'react'

interface ScenarioCardProps {
  title: string
  description: string
  /** The ways to start it. */
  children?: ReactNode
}

const cardStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-4)',
  width: '100%',
  padding: 'var(--space-6)',
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-lg)',
  boxShadow: 'var(--shadow-sm)',
}
const titleStyle: CSSProperties = {
  fontSize: '1.25rem',
  fontWeight: 'var(--weight-semibold)',
  color: 'var(--color-text)',
}
const descriptionStyle: CSSProperties = {
  color: 'var(--color-text-muted)',
  lineHeight: 'var(--leading-relaxed)',
}

/** What a scenario is about. */
export default function ScenarioCard({ title, description, children }: ScenarioCardProps) {
  return (
    <div style={cardStyle}>
      <h2 style={titleStyle}>{title}</h2>
      <p style={descriptionStyle}>{description}</p>
      {children}
    </div>
  )
}
