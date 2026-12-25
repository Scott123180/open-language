import type { GuidedGoal, GuidedState } from '../../services/guidedApi'

const NO_HINTS = { words: [], start: null, phrase: null }

export const goalOf = (id: number, text: string): GuidedGoal => ({
  id,
  text,
  hints_opened: 0,
  hints: NO_HINTS,
})

export const TICKETS = goalOf(5, 'Say that you want two tickets to Seville for tomorrow morning.')
const HINTS = {
  words: [
    { word: 'dos billetes', meaning: 'two tickets' },
    { word: 'mañana por la mañana', meaning: 'tomorrow morning' },
  ],
  start: 'Quiero dos billetes…',
  phrase: 'Quiero dos billetes a Sevilla para mañana por la mañana.',
}

/** The goal as the server sends it: only the hints that have been opened. */
export const withHints = (goal: GuidedGoal, opened: 0 | 1 | 2 | 3): GuidedGoal => ({
  ...goal,
  hints_opened: opened,
  hints: {
    words: opened > 0 ? HINTS.words : [],
    start: opened > 1 ? HINTS.start : null,
    phrase: opened > 2 ? HINTS.phrase : null,
  },
})

export const WINDOW = goalOf(6, 'Say yes, and ask for one of them to be by the window.')

/** A new guided chat: nothing was said yet. Later states name what they add. */
export const guidedState = (over: Partial<GuidedState> = {}): GuidedState => ({
  next_step: 'open',
  goal: null,
  answered_goal: null,
  attempt: null,
  outcomes: {},
  latest_learner_message_id: null,
  last_message_id: null,
  state_number: 0,
  round: 1,
  joined: null,
  ...over,
})

export const ANSWERING = guidedState({
  next_step: 'answer',
  goal: TICKETS,
  last_message_id: 1,
  state_number: 2,
})

/** The answer to an attempt that was accepted. */
export const JOINED = guidedState({
  next_step: 'reply',
  answered_goal: TICKETS,
  outcomes: { 2: 'met' },
  latest_learner_message_id: 2,
  last_message_id: 2,
  state_number: 4,
  joined: { message_id: 2, content: 'Quiero dos billetes', withdrawn_message_ids: [] },
})

/** The same conversation, read again. */
export const JOINED_BEFORE = { ...JOINED, joined: null }
