export type Frame = Record<string, unknown>

const DATA_PREFIX = 'data: '

/**
 * Hands over each frame of a server-sent stream. A stream says itself that it is finished or has
 * failed, so one that just stops was cut off, and that is thrown like any broken connection.
 */
export async function readFrames(
  body: ReadableStream<Uint8Array>,
  onFrame: (frame: Frame) => void
): Promise<void> {
  let hasEnded = false
  for await (const line of untilBroken(linesOf(body), () => hasEnded)) {
    const frame = parseFrame(line)
    if (!frame) continue
    hasEnded ||= Boolean(frame.done) || frame.error !== undefined
    onFrame(frame)
  }
  if (!hasEnded) throw new Error('The stream stopped before its last frame.')
}

/** A connection that breaks after the last frame has cut nothing off. */
async function* untilBroken(
  lines: AsyncGenerator<string>,
  hasEnded: () => boolean
): AsyncGenerator<string> {
  try {
    yield* lines
  } catch (error) {
    if (!hasEnded()) throw error
  }
}

async function* linesOf(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let unfinished = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    const lines = (unfinished + decoder.decode(value, { stream: true })).split('\n')
    unfinished = lines.pop() ?? ''
    yield* lines
  }
}

/** Null for a line that carries no frame. A malformed frame is skipped: the last one still comes. */
function parseFrame(line: string): Frame | null {
  if (!line.startsWith(DATA_PREFIX)) return null
  try {
    return JSON.parse(line.slice(DATA_PREFIX.length))
  } catch {
    return null
  }
}
