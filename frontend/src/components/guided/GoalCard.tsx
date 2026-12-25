import { useEffect, useRef, type CSSProperties, type RefObject } from 'react'
import { isFocusFree } from '../../hooks/guided/useReturningFocus'
import type { FailureNotice, GuidedCard, RetryableRequest } from '../../services/guidedScreen'
import GoalText from './GoalText'
import GotItAcross from './GotItAcross'

interface GoalCardProps {
  card: GuidedCard
  nativeLanguage: string
  onRetry: (request: RetryableRequest) => void
}

const cardStyle: CSSProperties = {
  flexShrink: 0,
  margin: '0 var(--space-3) 10px',
  padding: '14px var(--space-4)',
  background: 'var(--color-surface)',
  color: 'var(--color-text)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-lg)',
  boxShadow: 'var(--shadow-lg)',
}
const metStyle: CSSProperties = { ...cardStyle, borderColor: 'var(--color-success)' }
const waitingStyle: CSSProperties = { color: 'var(--color-text-muted)' }
const messageStyle: CSSProperties = { marginBottom: 'var(--space-2)', fontSize: '15px' }
const retryStyle: CSSProperties = {
  padding: '0 18px',
  background: 'var(--color-primary)',
  color: 'var(--color-text-on-primary)',
  borderRadius: 'var(--radius-md)',
  fontWeight: 'var(--weight-semibold)',
}

/** Pinned above the message box: what to say, or why there is no goal now (012 FR-033, FR-034). */
export default function GoalCard(props: GoalCardProps) {
  const { card } = props
  const isMet = card.kind === 'goal' && card.isMet
  return (
    <section
      key={keyOf(card)}
      aria-label="Goal"
      className={card.kind === 'waiting' ? undefined : 'motion-rise'}
      style={isMet ? metStyle : cardStyle}
    >
      <CardContent {...props} />
    </section>
  )
}

/** A new card rises in. A goal keeps its card while it is met. */
const keyOf = (card: GuidedCard): string =>
  card.kind === 'goal' ? `goal-${card.goal.id}` : card.kind

function CardContent({ card, nativeLanguage, onRetry }: GoalCardProps) {
  if (card.kind === 'waiting') return <p style={waitingStyle}>{card.text}</p>
  if (card.kind === 'failed') return <Failure notice={card} onRetry={onRetry} />
  return (
    <>
      <GoalText text={card.goal.text} language={nativeLanguage} />
      {card.isMet && <GotItAcross isNew />}
      {card.notice && <Failure notice={card.notice} onRetry={onRetry} />}
    </>
  )
}

interface FailureProps {
  notice: FailureNotice
  onRetry: (request: RetryableRequest) => void
}

/** The screen's live region announces the message. */
function Failure({ notice, onRetry }: FailureProps) {
  const button = useFreeFocus()
  return (
    <>
      <p style={messageStyle}>{notice.message}</p>
      <button ref={button} type="button" onClick={() => onRetry(notice.retry)} style={retryStyle}>
        Retry
      </button>
    </>
  )
}

/** Takes focus when it appears, but not from something that the learner is using. */
function useFreeFocus(): RefObject<HTMLButtonElement> {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (isFocusFree()) button.current?.focus()
  }, [])
  return button
}
