import { useEffect, useRef, type ComponentProps, type CSSProperties, type RefObject } from 'react'
import { isFocusFree } from '../../hooks/guided/useReturningFocus'
import type { FailureNotice, GuidedCard, RetryableRequest } from '../../services/guidedScreen'
import GoalHints, { type CardLanguages } from './GoalHints'
import GoalText from './GoalText'
import GotItAcross from './GotItAcross'

interface GoalCardProps {
  card: GuidedCard
  languages: CardLanguages
  onRetry: (request: RetryableRequest) => void
  onOpenHint: () => void
  /** Undefined without a voice for the practice language. */
  onListen?: () => void
}

const cardStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  // It gives way before the goal or the message box would leave the screen. The hints scroll.
  flexShrink: 1,
  minHeight: 0,
  margin: '0 var(--space-3) 10px',
  padding: '14px var(--space-4) var(--space-2)',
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
  alignSelf: 'flex-start',
  flexShrink: 0,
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
  const section = useFocusAfterLastHint(card)
  return (
    <section
      ref={section}
      tabIndex={-1}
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

/** The last hint takes its button away, and focus with it. */
function useFocusAfterLastHint(card: GuidedCard): RefObject<HTMLElement> {
  const section = useRef<HTMLElement>(null)
  const goalId = card.kind === 'goal' && card.hint ? card.goal.id : null
  const hasButton = card.kind === 'goal' && card.hint?.label != null
  const last = useRef({ goalId, hasButton })
  useEffect(() => {
    const before = last.current
    last.current = { goalId, hasButton }
    const isButtonGone = before.hasButton && !hasButton && before.goalId === goalId
    if (isButtonGone && isFocusFree()) section.current?.focus()
  }, [goalId, hasButton])
  return section
}

function CardContent(props: GoalCardProps) {
  const { card, languages, onRetry } = props
  if (card.kind === 'waiting') return <p style={waitingStyle}>{card.text}</p>
  if (card.kind === 'failed') return <Failure notice={card} onRetry={onRetry} />
  return (
    <>
      <GoalText text={card.goal.text} language={languages.native} />
      {card.isMet && <GotItAcross isNew />}
      {card.hint && <Hints {...props} goal={card.goal} offer={card.hint} />}
      {card.notice && <Failure notice={card.notice} onRetry={onRetry} />}
    </>
  )
}

type HintsProps = GoalCardProps & Pick<ComponentProps<typeof GoalHints>, 'goal' | 'offer'>

const Hints = ({ goal, offer, languages, onOpenHint, onListen }: HintsProps) => (
  <GoalHints {...{ goal, offer, languages, onListen }} onOpen={onOpenHint} />
)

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
