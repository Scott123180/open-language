/** What the message box needs to know about a message it handed over. */
export interface SendOutcome {
  onSaved: () => void
  /** Nothing was saved: the words must not be lost (012 FR-025). */
  onRefused: () => void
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
