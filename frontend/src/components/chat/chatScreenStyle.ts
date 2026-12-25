import type { CSSProperties } from 'react'

/** A chat fills the window. Only its messages scroll. */
export const chatScreenStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  height: '100vh',
  background: 'var(--color-bg)',
}
