import { useRef, useState } from 'react'
import type { FeedbackNoteData, Message } from '../../services/api'

export interface TranscriptEntry {
  /** Set once, when the entry is added: results kept inside a bubble must follow their message. */
  key: string
  id?: number
  role: 'user' | 'assistant'
  content: string
  status: 'sent' | 'streaming'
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
  return {
    entries,
    restore: (saved: Message[]) => setEntries(saved.map(savedEntry).map(withKey)),
    startOpening: () => setEntries([withKey(replyEntry())]),
    addLearnerMessage: (id: number, content: string) => append(learnerEntry(id, content)),
    addWaitingReply: () => append(replyEntry()),
    appendToken,
    finishReply: (id: number) => setEntries((current) => withFinishedReply(current, id)),
    dropEmptyReply: () => setEntries(withoutEmptyReply),
  }
}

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

function groupByMessage(notes: FeedbackNoteData[]): NotesByMessage {
  return notes.reduce<NotesByMessage>((grouped, note) => {
    grouped[note.message_id] = [...(grouped[note.message_id] ?? []), note]
    return grouped
  }, {})
}
