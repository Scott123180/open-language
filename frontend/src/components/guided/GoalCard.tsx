import { useEffect, useRef, type ComponentProps, type CSSProperties, type RefObject } from 'react'
import { isFocusFree, useFreeFocus } from '../../hooks/guided/useReturningFocus'
import { markedParts, type Mark } from '../../services/goalMarks'
import type { FailureNotice, GuidedCard, RetryableRequest } from '../../services/guidedScreen'
import { mainButtonStyle } from './cardButtonStyles'
import { DecisionButtons, FeedbackText, type DecisionActions } from './GoalFeedback'
import GoalHints, { type CardLanguages } from './GoalHints'
import GoalText from './GoalText'
import GotItAcross from './GotItAcross'

interface GoalCardProps extends DecisionActions {
  card: GuidedCard
  languages: CardLanguages
  onRetry: (request: RetryableRequest) => void
  onOpenHint: () => void
  onSwap: () => void
  /** Undefined without a voice for the practice language. */
  onListen?: () => void
  /** While the learner records. */
  isListenOff?: boolean
}

const cardStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  flexShrink: 0,
  margin: '0 var(--space-3) 10px',
  padding: '14px var(--space-4) var(--space-2)',
  background: 'var(--color-surface)',
  color: 'var(--color-text)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-lg)',
  boxShadow: 'var(--shadow-lg)',
}
/**
 * With hints or feedback it gives way, long before the transcript does. The hints scroll; where even
 * that is not enough, all of the card does, between the goal and the buttons. So these are always there.
 */
const yieldingStyle: CSSProperties = {
  ...cardStyle,
  flexShrink: 1000,
  minHeight: '144px',
  overflowY: 'auto',
}
/**
 * The goal and its two buttons. `goal-decision` makes what is scrolled to, or gets focus, stop between
 * them.
 */
const decisionStyle: CSSProperties = { ...yieldingStyle, minHeight: '152px' }
/** All of the border: its colour alone would not go back when the goal is met no longer. */
const metStyle: CSSProperties = { ...cardStyle, border: '1px solid var(--color-success)' }
const waitingStyle: CSSProperties = { color: 'var(--color-text-muted)' }
const messageStyle: CSSProperties = { marginBottom: 'var(--space-2)', fontSize: '15px' }
const retryStyle: CSSProperties = { ...mainButtonStyle, alignSelf: 'flex-start' }

/** Pinned above the message box: what to say, or why there is no goal now (012 FR-033, FR-034). */
export default function GoalCard(props: GoalCardProps) {
  const { card } = props
  const section = useFocusAfterLastHint(card)
  return (
    <section
      ref={section}
      tabIndex={-1}
      key={keyOf(card)}
      aria-label="Goal"
      className={classOf(card)}
      style={styleOf(card)}
    >
      <CardContent {...props} />
    </section>
  )
}

function classOf(card: GuidedCard): string | undefined {
  if (card.kind === 'waiting') return undefined
  return card.kind === 'goal' && card.decision ? 'motion-rise goal-decision' : 'motion-rise'
}

function styleOf(card: GuidedCard): CSSProperties {
  if (card.kind !== 'goal') return cardStyle
  if (card.isMet) return metStyle
  if (card.decision) return decisionStyle
  return card.goal.hints_opened > 0 ? yieldingStyle : cardStyle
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
  const { goal, hint, swap, decision, notice } = card
  const marks = decision?.marks ?? []
  return (
    <>
      <GoalText text={goal.text} language={languages.native} marks={marks} />
      {decision && (
        <FeedbackText feedback={decision.feedback} markedWords={markedWords(goal.text, marks)} />
      )}
      {card.isMet && <GotItAcross isNew />}
      {hint && <Hints {...props} {...{ goal, swap }} offer={hint} />}
      {decision && <DecisionButtons {...props} decision={decision} />}
      {notice && <Failure notice={notice} onRetry={onRetry} />}
    </>
  )
}

const markedWords = (text: string, marks: Mark[]): string[] =>
  markedParts(text, marks)
    .filter(({ isMarked }) => isMarked)
    .map((part) => part.text)

type HintsProps = GoalCardProps & Pick<ComponentProps<typeof GoalHints>, 'goal' | 'offer' | 'swap'>

const Hints = ({ goal, offer, swap, languages, onOpenHint, onSwap, ...listening }: HintsProps) => (
  <GoalHints {...{ goal, offer, swap, languages, onSwap }} {...listening} onOpen={onOpenHint} />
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
