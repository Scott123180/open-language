export interface Mark {
  start: number
  end: number
}

export interface TextPart {
  text: string
  isMarked: boolean
}

/** Cuts a text at its marks. The server counts whole characters, so an emoji is one, not two. */
export function markedParts(text: string, marks: readonly Mark[]): TextPart[] {
  const characters = Array.from(text)
  const parts: TextPart[] = []
  let done = 0
  const cutUntil = (end: number, isMarked: boolean) => {
    if (end > done) parts.push({ text: characters.slice(done, end).join(''), isMarked })
    done = Math.max(done, end)
  }
  for (const { start, end } of marks) {
    cutUntil(start, false)
    cutUntil(end, true)
  }
  cutUntil(characters.length, false)
  return parts
}

/** Where the words stand in a text, in its order. Words that it does not have are left out. */
export function wordsAsMarks(text: string, words: readonly string[]): Mark[] {
  return words.flatMap((word) => markOf(text, word)).sort((one, other) => one.start - other.start)
}

function markOf(text: string, word: string): Mark[] {
  const index = text.indexOf(word)
  if (index < 0) return []
  const start = Array.from(text.slice(0, index)).length
  return [{ start, end: start + Array.from(word).length }]
}
