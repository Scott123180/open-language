/** What the message box needs to know about a message it handed over. */
export interface SendOutcome {
  onSaved: () => void
  /** Nothing was saved: the words must not be lost (012 FR-025). */
  onRefused: () => void
}

/**
 * For a screen where the words leave the box as soon as they are sent, so `onSaved` comes first:
 * a guided practice (012 ui-state §1).
 */
export interface AttemptOutcome extends SendOutcome {
  /** The words did not arrive, or nobody knows: they go back in the box. */
  onReturned: () => void
  /** After `onReturned`: they had arrived, so they leave again unless the learner changed the box. */
  onFound: () => void
}

/** Reports only what happened first: a failure after the message was saved is the reply's. */
export function firstOutcomeOf(outcome: SendOutcome): SendOutcome {
  let isReported = false
  const once = (report: () => void) => () => {
    if (!isReported) report()
    isReported = true
  }
  return { onSaved: once(outcome.onSaved), onRefused: once(outcome.onRefused) }
}
