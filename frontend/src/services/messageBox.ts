import type { TranscriptionResult } from './api'

export interface HeardWords {
  confidence: number | null
  isLow: boolean
}

/** What waits to be sent: typed text up to the join, and app text after it (012 FR-005). */
export interface MessageBox {
  text: string
  /** Null when the box holds only typed text. */
  join: number | null
  heard: HeardWords | null
}

/** The changed part of an edit: `start` to `end` in the old text. */
interface Change {
  start: number
  end: number
}

/** A first or last letter that matches by chance looks like a letter that was left. */
const LETTERS_LEFT_BY_CHANCE = 1

export const EMPTY_BOX: MessageBox = { text: '', join: null, heard: null }

const typedOnly = (text: string): MessageBox => ({ text, join: null, heard: null })

/** The box after an edit, with the join where FR-005's first fitting rule puts it. */
export function edited(box: MessageBox, newText: string): MessageBox {
  if (box.join === null) return typedOnly(newText)
  const change = changeBetween(box.text, newText)
  if (isAppTextGone(box.text.length, box.join, change)) return typedOnly(newText)
  const growth = newText.length - box.text.length
  return { ...box, text: newText, join: movedJoin(box.join, change, growth) }
}

/** Keeps what is before the join and replaces the rest with the heard words (FR-004). */
export function withHeardText(box: MessageBox, transcription: TranscriptionResult): MessageBox {
  const { text, confidence, is_low_confidence } = transcription
  return withAppText(box, text.trim(), { confidence, isLow: is_low_confidence })
}

/** Puts a sent message back in the box, for Redo and Try again (FR-059). */
export function withReturnedText(box: MessageBox, text: string): MessageBox {
  return withAppText(box, text, null)
}

/** Only what is before the join: with review off, heard words are sent alone (FR-010). */
export function withoutAppText({ text, join }: MessageBox): MessageBox {
  return typedOnly(join === null ? text : text.slice(0, join))
}

/** Only what is after the join: what is left when the words before it have been sent. */
export function onlyAppText({ text, join, heard }: MessageBox): MessageBox {
  return join === null ? EMPTY_BOX : { text: text.slice(join), join: 0, heard }
}

function withAppText(box: MessageBox, appText: string, heard: HeardWords | null): MessageBox {
  const typed = withSpaceAfter(withoutAppText(box).text)
  return { text: typed + appText, join: typed.length, heard }
}

const withSpaceAfter = (text: string): string => (/\S$/.test(text) ? `${text} ` : text)

/** Sets aside the longest shared ending, and then the longest shared beginning. */
function changeBetween(before: string, after: string): Change {
  const shorter = Math.min(before.length, after.length)
  let ending = 0
  while (ending < shorter && endingLetter(before, ending) === endingLetter(after, ending)) ending++
  let start = 0
  while (start < shorter - ending && before[start] === after[start]) start++
  return { start, end: before.length - ending }
}

const endingLetter = (text: string, fromEnd: number) => text[text.length - 1 - fromEnd]

/** Rule 1: the edit took the app text away. */
function isAppTextGone(length: number, join: number, { start, end }: Change): boolean {
  const removed = end - Math.max(start, join)
  return removed > 0 && length - join - removed <= LETTERS_LEFT_BY_CHANCE
}

/** Rules 2 to 4: across the join, up to it, and after it. */
function movedJoin(join: number, { start, end }: Change, growth: number): number {
  if (start < join && end > join) return start
  return end <= join ? join + growth : join
}
