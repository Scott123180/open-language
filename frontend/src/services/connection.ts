export const CONNECTION_LOST = 'The connection was lost.'
export const CONNECTION_LOST_UNSENT = `${CONNECTION_LOST} Your words are still in the message box.`

/** Reads a stream, and reports a connection that fails before or during it. It never throws. */
export async function reportingLostConnection(
  read: () => Promise<void>,
  onError: (message: string) => void
): Promise<void> {
  try {
    await read()
  } catch {
    onError(CONNECTION_LOST)
  }
}

/**
 * The same for a message, whose words wait in the box until `read` says it was saved. Before
 * that, nobody knows whether it was: `onUnconfirmed` is for a caller that can find out.
 */
export async function reportingLostMessage(
  read: (markSaved: () => void) => Promise<void>,
  onError: (message: string) => void,
  onUnconfirmed: () => void = () => onError(CONNECTION_LOST_UNSENT)
): Promise<void> {
  let isSaved = false
  try {
    await read(() => {
      isSaved = true
    })
  } catch {
    if (isSaved) onError(CONNECTION_LOST)
    else onUnconfirmed()
  }
}
