import { useEffect, useRef } from 'react'
import type { GuidedGoal } from '../../services/guidedApi'
import { newestHint } from '../../services/guidedHints'
import { screenText, type GuidedCard, type GuidedScreen } from '../../services/guidedScreen'
import type { Announcer } from '../useAnnouncement'

/** The live region says what the screen now shows (012 ui-state §6). */
export function useScreenAnnouncements(screen: GuidedScreen, { announce }: Announcer): void {
  const { card, attempt, isRedoing } = screen
  const goalCard = card?.kind === 'goal' ? card : null
  const text = screenText(screen)
  const isGoalAlone = goalCard !== null && !attempt && isPlain(goalCard)
  // A redo says itself which goal came back.
  const isKnown = isGoalAlone && isRedoing
  useNews(isKnown ? null : text, isGoalAlone && !isKnown ? goalCard.goal.id : null, announce)
  const helpMessage = goalCard?.swap?.message ?? goalCard?.hint?.message
  useEffect(() => {
    if (helpMessage) announce(helpMessage)
  }, [helpMessage, announce])
  useNewHint(goalCard?.goal ?? null, announce)
}

type GoalCard = Extract<GuidedCard, { kind: 'goal' }>

const isPlain = ({ isMet, notice, decision }: GoalCard): boolean =>
  !isMet && notice === null && decision === null

/** A goal is news once. It also comes back when Try again clears the feedback. */
function useNews(text: string | null, goalId: number | null, announce: Announcer['announce']) {
  const announcedGoalId = useRef<number | null>(null)
  useEffect(() => {
    const isKnown = goalId !== null && goalId === announcedGoalId.current
    if (goalId !== null) announcedGoalId.current = goalId
    if (text && !isKnown) announce(text)
  }, [text, goalId, announce])
}

/** Hints that a goal came with are not new. */
function useNewHint(goal: GuidedGoal | null, announce: Announcer['announce']): void {
  const last = useRef(goal)
  useEffect(() => {
    const before = last.current
    last.current = goal
    const isNew = goal && before?.id === goal.id && goal.hints_opened > before.hints_opened
    const text = isNew ? newestHint(goal) : null
    if (text) announce(text)
  }, [goal, announce])
}
