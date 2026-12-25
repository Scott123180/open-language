import { describe, expect, it } from 'vitest'
import { markedParts, wordsAsMarks } from './goalMarks'

const marked = (text: string, marks: { start: number; end: number }[]) =>
  markedParts(text, marks)
    .filter(({ isMarked }) => isMarked)
    .map((part) => part.text)

describe('markedParts — ranges as the server counts them', () => {
  it('is one plain part without marks', () => {
    expect(markedParts('Say hello.', [])).toEqual([{ text: 'Say hello.', isMarked: false }])
  })

  it('cuts the text at each mark, and loses nothing', () => {
    const text = 'Say when, and where.'
    const parts = markedParts(text, [
      { start: 4, end: 8 },
      { start: 14, end: 19 },
    ])

    expect(parts.filter(({ isMarked }) => isMarked).map((part) => part.text)).toEqual([
      'when',
      'where',
    ])
    expect(parts.map((part) => part.text).join('')).toBe(text)
  })

  it('counts an emoji before the mark as one character', () => {
    expect(marked('Say 🎉👍 tomorrow.', [{ start: 7, end: 15 }])).toEqual(['tomorrow'])
  })

  it('marks a whole goal', () => {
    expect(markedParts('Say 🎉.', [{ start: 0, end: 6 }])).toEqual([
      { text: 'Say 🎉.', isMarked: true },
    ])
  })
})

describe('wordsAsMarks — the marked words, found again in the feedback', () => {
  it('finds each, in the order of the feedback', () => {
    const feedback = "🎉 You didn't say when: tomorrow, or where: Seville."
    const marks = wordsAsMarks(feedback, ['Seville', 'tomorrow'])

    expect(marked(feedback, marks)).toEqual(['tomorrow', 'Seville'])
  })

  it('leaves out words that the feedback does not have', () => {
    expect(wordsAsMarks('Not yet.', ['Say hello.'])).toEqual([])
  })
})
