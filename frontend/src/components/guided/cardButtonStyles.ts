import type { CSSProperties } from 'react'

const buttonStyle: CSSProperties = { flexShrink: 0, borderRadius: 'var(--radius-md)' }

/** The one thing that the card suggests to do. */
export const mainButtonStyle: CSSProperties = {
  ...buttonStyle,
  padding: '0 18px',
  background: 'var(--color-primary)',
  color: 'var(--color-text-on-primary)',
  fontWeight: 'var(--weight-semibold)',
}
export const otherButtonStyle: CSSProperties = {
  ...buttonStyle,
  padding: '0 var(--space-4)',
  background: 'transparent',
  color: 'var(--color-text)',
  border: '1px solid var(--color-border)',
  fontWeight: 'var(--weight-medium)',
}
