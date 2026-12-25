import { useEffect, useRef } from 'react'
import type { GuidedGoal } from '../../services/guidedApi'
import { newestHint } from '../../services/guidedHints'
import { cardText, type GuidedCard } from '../../services/guidedScreen'
import type { Announcer } from '../useAnnouncement'

/** The screen's live region says what the card now shows (012 ui-state §6). */
export function useCardAnnouncements(card: GuidedCard | null, { announce }: Announcer): void {
  const text = card && cardText(card)
  useEffect(() => {
    if (text) announce(text)
  }, [text, announce])
  const goalCard = card?.kind === 'goal' ? card : null
  const hintMessage = goalCard?.hint?.message
  useEffect(() => {
    if (hintMessage) announce(hintMessage)
  }, [hintMessage, announce])
  useNewHint(goalCard?.goal ?? null, announce)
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
