import { useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { FeedbackNoteData, Message } from '../../services/api'

export interface TranscriptEntry {
  /** Set once, when the entry is added: results kept inside a bubble must follow their message. */
  key: string
  id?: number
  role: 'user' | 'assistant'
  content: string
  /** `leaving`: replaced by a redo, and folding away. */
  status: 'sent' | 'streaming' | 'leaving'
}

type NewEntry = Omit<TranscriptEntry, 'key'>
type NotesByMessage = Record<number, FeedbackNoteData[]>

export interface Transcript {
  entries: TranscriptEntry[]
  notesByMessage: NotesByMessage
  restore: (messages: Message[]) => void
  /** Clears the transcript down to one waiting partner bubble. */
  startOpening: () => void
  addLearnerMessage: (messageId: number, content: string) => void
  addWaitingReply: () => void
  /** Adds to the reply that is arriving, or starts its bubble. */
  appendToken: (token: string) => void
  finishReply: (messageId: number) => void
  /** Removes the partner's bubble if the reply failed before its first word. */
  dropEmptyReply: () => void
  /** Removes the partner's bubble, with the part of the reply that it shows. */
  dropReply: () => void
  /** Makes a message, and everything after it, leave. */
  withdrawFrom: (messageId: number) => void
  dropLeaving: () => void
  restoreNotes: (notes: FeedbackNoteData[]) => void
  setNotes: (messageId: number, notes: FeedbackNoteData[]) => void
}

/** The conversation as shown: its messages in order, and the feedback notes under them. */
export function useTranscript(): Transcript {
  return { ...useEntries(), ...useNotes() }
}

function useEntries() {
  const { entries, setEntries, withKey, append } = useKeyedEntries()
  const appendToken = (token: string) => {
    const started = withKey(replyEntry())
    setEntries((current) => withToken(current, token, started))
  }
  const restore = (saved: Message[]) => {
    const restored = saved.map(savedEntry).map(withKey)
    setEntries((current) => withKnownKeys(restored, current))
  }
  return {
    ...{ entries, restore, appendToken, ...removals(setEntries) },
    startOpening: () => setEntries([withKey(replyEntry())]),
    addLearnerMessage: (id: number, content: string) => append(learnerEntry(id, content)),
    addWaitingReply: () => append(replyEntry()),
    finishReply: (id: number) => setEntries((current) => withFinishedReply(current, id)),
  }
}

const removals = (setEntries: Dispatch<SetStateAction<TranscriptEntry[]>>) => ({
  dropEmptyReply: () => setEntries(withoutEmptyReply),
  dropReply: () => setEntries(withoutReply),
  withdrawFrom: (id: number) => setEntries((current) => withLeavingFrom(current, id)),
  dropLeaving: () => setEntries((current) => current.filter(isStaying)),
})

/** Keys count up and are never used again, so a new entry cannot take over an old bubble. */
function useKeyedEntries() {
  const [entries, setEntries] = useState<TranscriptEntry[]>([])
  const given = useRef(0)
  const withKey = (entry: NewEntry) => ({ ...entry, key: `entry-${given.current++}` })
  const append = (entry: NewEntry) => {
    const added = withKey(entry)
    setEntries((current) => [...current, added])
  }
  return { entries, setEntries, withKey, append }
}

function useNotes() {
  const [notesByMessage, setNotesByMessage] = useState<NotesByMessage>({})
  return {
    notesByMessage,
    restoreNotes: (notes: FeedbackNoteData[]) => setNotesByMessage(groupByMessage(notes)),
    setNotes: (messageId: number, notes: FeedbackNoteData[]) =>
      setNotesByMessage((current) => ({ ...current, [messageId]: notes })),
  }
}

const replyEntry = (): NewEntry => ({ role: 'assistant', content: '', status: 'streaming' })

const learnerEntry = (id: number, content: string): NewEntry => ({
  id,
  role: 'user',
  content,
  status: 'sent',
})

const savedEntry = ({ id, role, content }: Message): NewEntry => ({
  id,
  role,
  content,
  status: 'sent',
})

function arrivingReply(entries: TranscriptEntry[]): TranscriptEntry | null {
  const last = entries[entries.length - 1]
  return last?.role === 'assistant' && last.status === 'streaming' ? last : null
}

function withToken(
  entries: TranscriptEntry[],
  token: string,
  started: TranscriptEntry
): TranscriptEntry[] {
  const reply = arrivingReply(entries)
  if (!reply) return [...entries, { ...started, content: token }]
  return [...entries.slice(0, -1), { ...reply, content: reply.content + token }]
}

function withFinishedReply(entries: TranscriptEntry[], id: number): TranscriptEntry[] {
  const reply = arrivingReply(entries)
  return reply ? [...entries.slice(0, -1), { ...reply, id, status: 'sent' }] : entries
}

function withoutEmptyReply(entries: TranscriptEntry[]): TranscriptEntry[] {
  return arrivingReply(entries)?.content === '' ? entries.slice(0, -1) : entries
}

const withoutReply = (entries: TranscriptEntry[]): TranscriptEntry[] =>
  arrivingReply(entries) ? entries.slice(0, -1) : entries

export const isStaying = ({ status }: TranscriptEntry): boolean => status !== 'leaving'

function withLeavingFrom(entries: TranscriptEntry[], id: number): TranscriptEntry[] {
  const first = entries.findIndex((entry) => entry.id === id)
  if (first < 0) return entries
  return entries.map((entry, index) => (index < first ? entry : { ...entry, status: 'leaving' }))
}

/** A message that is already shown keeps its bubble, and the results inside it. */
function withKnownKeys(restored: TranscriptEntry[], current: TranscriptEntry[]): TranscriptEntry[] {
  const keys = new Map(current.map(({ id, key }) => [id, key]))
  return restored.map((entry) => ({ ...entry, key: keys.get(entry.id) ?? entry.key }))
}

type SavedLine = Pick<TranscriptEntry, 'role' | 'content'> & {
  id?: number
  status?: TranscriptEntry['status']
}

/** The learner's latest message: the only one that can be redone (012 FR-013). */
export function latestLearnerLine(lines: SavedLine[]): { id: number; content: string } | null {
  const own = lines.filter(({ role, status }) => role === 'user' && status !== 'leaving')
  const { id, content } = own[own.length - 1] ?? {}
  return id === undefined || content === undefined ? null : { id, content }
}

function groupByMessage(notes: FeedbackNoteData[]): NotesByMessage {
  return notes.reduce<NotesByMessage>((grouped, note) => {
    grouped[note.message_id] = [...(grouped[note.message_id] ?? []), note]
    return grouped
  }, {})
}
