import type { CSSProperties } from 'react'
import { markedParts, type Mark } from '../../services/goalMarks'
import { YOU_WANT_TO_SAY } from '../../services/guidedScreen'

interface GoalTextProps {
  text: string
  /** The conversation's native language, which the goal is written in. */
  language: string
  /** What did not come across. */
  marks?: Mark[]
}

const labelStyle: CSSProperties = {
  fontSize: 'var(--text-sm)',
  fontWeight: 'var(--weight-medium)',
  color: 'var(--color-text-muted)',
}
const markStyle: CSSProperties = {
  background: 'none',
  color: 'var(--color-warning-text)',
  textDecoration: 'underline wavy var(--color-warning) 1.5px',
  textUnderlineOffset: '5px',
}
const goalStyle: CSSProperties = {
  flexShrink: 0,
  margin: '2px 0 6px',
  fontSize: 'var(--text-md)',
  fontWeight: 'var(--weight-semibold)',
  lineHeight: 1.35,
}

/** What the learner wants to say, in words they know. */
export default function GoalText({ text, language, marks = [] }: GoalTextProps) {
  return (
    <>
      <p style={labelStyle}>{YOU_WANT_TO_SAY}</p>
      <p style={goalStyle} lang={language}>
        {markedParts(text, marks).map((part, index) =>
          part.isMarked ? (
            <mark key={index} className="motion-mark" style={markStyle}>
              {part.text}
            </mark>
          ) : (
            part.text
          )
        )}
      </p>
    </>
  )
}
