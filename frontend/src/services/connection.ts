const CONNECTION_LOST = 'The connection was lost.'
const CONNECTION_LOST_UNSENT = `${CONNECTION_LOST} Your words are still in the message box.`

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

/** The same for a message, whose words wait in the box until `read` says it was saved. */
export async function reportingLostMessage(
  read: (markSaved: () => void) => Promise<void>,
  onError: (message: string) => void
): Promise<void> {
  let isSaved = false
  try {
    await read(() => {
      isSaved = true
    })
  } catch {
    onError(isSaved ? CONNECTION_LOST : CONNECTION_LOST_UNSENT)
  }
}
