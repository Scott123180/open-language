import type { CSSProperties } from 'react'
import { GOT_IT_ACROSS } from '../../services/guidedScreen'
import { IconCheck } from '../shared/icons'

const style: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '5px',
  color: 'var(--color-success)',
  fontSize: 'var(--text-sm)',
  fontWeight: 'var(--weight-semibold)',
}

/** The goal was met. The tick draws in when that has just happened (012 FR-055, FR-071). */
export default function GotItAcross({ isNew = false }: { isNew?: boolean }) {
  return (
    <span className={isNew ? 'motion-tick' : undefined} style={style}>
      <IconCheck size={18} />
      {GOT_IT_ACROSS}
    </span>
  )
}
