import { describe, it, expect } from 'vitest'
import {
  EMPTY_BOX,
  edited,
  onlyAppText,
  withHeardText,
  withoutAppText,
  withReturnedText,
  type MessageBox,
} from './messageBox'

const FIRST = 'quiero dos billones'
const SECOND = 'quiero dos billetes'

const heard = (text: string, confidence: number | null = 0.9, isLow = false) => ({
  text,
  detected_language: 'es',
  confidence,
  is_low_confidence: isLow,
})

const typed = (text: string): MessageBox => edited(EMPTY_BOX, text)

/** A box written as the spec writes it, with the join shown as "|". */
const boxAt = (shown: string): MessageBox => {
  const [before, app] = shown.split('|')
  return { text: before + app, join: before.length, heard: { confidence: 0.9, isLow: false } }
}

interface Edit {
  /** The selected text that is replaced; empty inserts at `at`. */
  selected: string
  at?: number
  words: string
}

const replaceOnce = (box: MessageBox, { selected, at, words }: Edit): MessageBox => {
  const start = at ?? box.text.indexOf(selected)
  return edited(box, box.text.slice(0, start) + words + box.text.slice(start + selected.length))
}

const paste = replaceOnce

/** The first letter replaces the selection, and each later one follows it. */
const type = (box: MessageBox, edit: Edit): MessageBox => {
  const start = edit.at ?? box.text.indexOf(edit.selected)
  const [first, ...rest] = [...edit.words]
  const begun = replaceOnce(box, { ...edit, at: start, words: first })
  return rest.reduce(
    (current, letter, index) =>
      replaceOnce(current, { selected: '', at: start + index + 1, words: letter }),
    begun
  )
}

const WITH_TYPED = `Hola, |${FIRST}`
const HEARD_ONLY = `|${FIRST}`

const EDITS: [string, string, Edit, string][] = [
  [
    'words added before the typed text',
    WITH_TYPED,
    { selected: '', at: 0, words: 'Buenos días. ' },
    `Buenos días. Hola, ${SECOND}`,
  ],
  ['a heard word changed', WITH_TYPED, { selected: 'dos', words: 'tres' }, `Hola, ${SECOND}`],
  [
    'words added at the end',
    WITH_TYPED,
    { selected: '', at: `Hola, ${FIRST}`.length, words: ' por favor' },
    `Hola, ${SECOND}`,
  ],
  [
    'a selection across the join replaced',
    WITH_TYPED,
    { selected: 'Hola, quiero', words: 'Necesito' },
    SECOND,
  ],
  [
    'all the heard text replaced',
    WITH_TYPED,
    { selected: FIRST, words: 'necesito' },
    `Hola, necesito ${SECOND}`,
  ],
  [
    'everything selected and replaced',
    HEARD_ONLY,
    { selected: FIRST, words: 'Perdón,' },
    `Perdón, ${SECOND}`,
  ],
]

describe('the message box — recording again (FR-004, FR-005)', () => {
  it('replaces the heard text and keeps the typed text when nothing was edited', () => {
    expect(withHeardText(boxAt(WITH_TYPED), heard(SECOND)).text).toBe(`Hola, ${SECOND}`)
  })

  it.each(EDITS)('typed letter by letter: %s', (_name, shown, edit, expected) => {
    expect(withHeardText(type(boxAt(shown), edit), heard(SECOND)).text).toBe(expected)
  })

  it.each(EDITS)('pasted: %s', (_name, shown, edit, expected) => {
    expect(withHeardText(paste(boxAt(shown), edit), heard(SECOND)).text).toBe(expected)
  })

  it.each([
    ['typed letter by letter', type],
    ['pasted', paste],
  ])('a cleared box counts as typed text when %s', (_name, write) => {
    const cleared = edited(boxAt(HEARD_ONLY), '')
    const written = write(cleared, { selected: '', at: 0, words: 'Perdón,' })

    expect(withHeardText(written, heard(SECOND)).text).toBe(`Perdón, ${SECOND}`)
  })

  it('keeps a word typed over the heard text when both start with the same letter', () => {
    const written = type(boxAt(HEARD_ONLY), { selected: FIRST, words: 'queso' })

    expect(withHeardText(written, heard(SECOND)).text).toBe(`queso ${SECOND}`)
  })

  it('keeps words inserted exactly at the join', () => {
    const written = type(boxAt(WITH_TYPED), { selected: '', at: 6, words: 'señor, ' })

    expect(withHeardText(written, heard(SECOND)).text).toBe(`Hola, señor, ${SECOND}`)
  })
})

describe('the message box — heard text arriving', () => {
  it('goes into an empty box with the join at the start', () => {
    expect(withHeardText(EMPTY_BOX, heard(FIRST, 0.9))).toEqual({
      text: FIRST,
      join: 0,
      heard: { confidence: 0.9, isLow: false },
    })
  })

  it('follows typed text after one added space, which belongs to the typed text', () => {
    expect(withHeardText(typed('Hola,'), heard(FIRST))).toMatchObject({
      text: `Hola, ${FIRST}`,
      join: 6,
    })
  })

  it('adds no second space', () => {
    expect(withHeardText(typed('Hola, '), heard(FIRST)).text).toBe(`Hola, ${FIRST}`)
  })

  it('leaves out the space around what was heard', () => {
    expect(withHeardText(EMPTY_BOX, heard(` ${FIRST} `)).text).toBe(FIRST)
  })

  it('remembers low confidence, and forgets it with the next recording', () => {
    const unsure = withHeardText(EMPTY_BOX, heard(FIRST, 0.31, true))

    expect(unsure.heard).toEqual({ confidence: 0.31, isLow: true })
    expect(withHeardText(unsure, heard(SECOND, 0.9)).heard?.isLow).toBe(false)
  })
})

describe('the message box — what an edit does to the heard text', () => {
  it('forgets it when the box is cleared', () => {
    expect(edited(boxAt(WITH_TYPED), '')).toEqual(EMPTY_BOX)
  })

  it('forgets it when the edit removes the join', () => {
    expect(paste(boxAt(WITH_TYPED), { selected: FIRST, words: 'necesito' })).toEqual({
      text: 'Hola, necesito',
      join: null,
      heard: null,
    })
  })

  it('keeps it when a heard word is corrected', () => {
    const corrected = paste(boxAt(HEARD_ONLY), { selected: 'billones', words: 'billetes' })

    expect(corrected).toEqual({ ...boxAt(HEARD_ONLY), text: SECOND })
  })

  it('leaves the box as it was when the text did not change', () => {
    expect(edited(boxAt(WITH_TYPED), `Hola, ${FIRST}`)).toEqual(boxAt(WITH_TYPED))
  })
})

describe('the message box — returned text (FR-059)', () => {
  it('counts as app text, so a recording replaces all of it', () => {
    const returned = withReturnedText(EMPTY_BOX, FIRST)

    expect(returned).toEqual({ text: FIRST, join: 0, heard: null })
    expect(withHeardText(returned, heard(SECOND)).text).toBe(SECOND)
  })
})

describe('the message box — only the app text', () => {
  it('leaves out what is before the join', () => {
    expect(onlyAppText(boxAt(WITH_TYPED))).toEqual(boxAt(HEARD_ONLY))
  })

  it('leaves nothing of a box that holds only typed text', () => {
    expect(onlyAppText(typed('Hola,'))).toEqual(EMPTY_BOX)
  })
})

describe('the message box — without app text (FR-010)', () => {
  it('keeps what is before the join', () => {
    expect(withoutAppText(boxAt(WITH_TYPED))).toEqual({ text: 'Hola, ', join: null, heard: null })
  })

  it('keeps all of a box that holds only typed text', () => {
    expect(withoutAppText(typed('Hola,'))).toEqual(typed('Hola,'))
  })
})
