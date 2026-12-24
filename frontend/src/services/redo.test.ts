import { describe, expect, it } from 'vitest'
import { canRedo, type ChatMoment } from './redo'

const quiet: ChatMoment = {
  hasLearnerMessage: true,
  isReplyArriving: false,
  isRecording: false,
  isTranscribing: false,
  isAttemptOpen: false,
  hasEnded: false,
}

describe('canRedo (012 FR-013, FR-014)', () => {
  it('offers the latest message, also when its reply never came', () => {
    expect(canRedo(quiet)).toBe(true)
  })

  it.each<[string, Partial<ChatMoment>]>([
    ['the learner has said nothing', { hasLearnerMessage: false }],
    ['a reply is arriving', { isReplyArriving: true }],
    ['the learner is recording', { isRecording: true }],
    ['a recording is being processed', { isTranscribing: true }],
    ['an attempt is being checked or awaits a decision', { isAttemptOpen: true }],
    ['the chat has ended', { hasEnded: true }],
  ])('does not offer it while %s', (_case, moment) => {
    expect(canRedo({ ...quiet, ...moment })).toBe(false)
  })
})
