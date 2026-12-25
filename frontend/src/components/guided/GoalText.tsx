import type { CSSProperties } from 'react'
import { YOU_WANT_TO_SAY } from '../../services/guidedScreen'

interface GoalTextProps {
  text: string
  /** The conversation's native language, which the goal is written in. */
  language: string
}

const labelStyle: CSSProperties = {
  fontSize: 'var(--text-sm)',
  fontWeight: 'var(--weight-medium)',
  color: 'var(--color-text-muted)',
}
const goalStyle: CSSProperties = {
  margin: '2px 0 6px',
  fontSize: 'var(--text-md)',
  fontWeight: 'var(--weight-semibold)',
  lineHeight: 1.35,
}

/** What the learner wants to say, in words they know. */
export default function GoalText({ text, language }: GoalTextProps) {
  return (
    <>
      <p style={labelStyle}>{YOU_WANT_TO_SAY}</p>
      <p style={goalStyle} lang={language}>
        {text}
      </p>
    </>
  )
}
