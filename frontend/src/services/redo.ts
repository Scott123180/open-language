/** What decides whether the learner's latest message can be said again now. */
export interface ChatMoment {
  hasLearnerMessage: boolean
  isReplyArriving: boolean
  isRecording: boolean
  isTranscribing: boolean
  /** Guided practice: an attempt is being checked, or awaits the learner's decision. */
  isAttemptOpen: boolean
  hasEnded: boolean
}

/** Whether Redo is offered. Podcasts never ask (012 FR-013, FR-014). */
export function canRedo(moment: ChatMoment): boolean {
  const isBusy = moment.isReplyArriving || moment.isAttemptOpen
  const isSpeaking = moment.isRecording || moment.isTranscribing
  return moment.hasLearnerMessage && !isBusy && !isSpeaking && !moment.hasEnded
}
