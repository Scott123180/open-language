import { useCallback, useEffect, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import * as api from '../services/api'
import type { ConversationSummary } from '../services/api'

export interface SummaryState {
  summary: ConversationSummary | null
  error: string | null
  isLoading: boolean
  retry: () => void
}

/**
 * Which version of the conversation a summary is about. Only a redo changes it (012 FR-022). It is
 * null while the reply to the new version is on its way: nothing old shows, and nothing is asked.
 */
export type SummaryRevision = number | null

interface FoundSummary {
  revision: SummaryRevision
  summary: ConversationSummary | null
  error: string | null
}

const UNCHANGED = 0

/**
 * The conversation's summary, fetched only while the panel is open and again when a line has
 * been added (FR-042). Reading it never touches the conversation itself (FR-041).
 */
export function useConversationSummary(
  conversationId: number,
  isOpen: boolean,
  lastMessageId?: number,
  revision: SummaryRevision = UNCHANGED,
): SummaryState {
  const nothing: FoundSummary = { revision, summary: null, error: null }
  const [latest, setLatest] = useState(nothing)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!isOpen || revision === null) return
    return fetchSummary(conversationId, revision, setLatest)
  }, [conversationId, isOpen, lastMessageId, revision, attempt])
  const retry = useCallback(() => setAttempt((count) => count + 1), [])
  const { summary, error } = latest.revision === revision ? latest : nothing
  return { summary, error, isLoading: isOpen && !summary && !error, retry }
}

function fetchSummary(
  conversationId: number,
  revision: SummaryRevision,
  setLatest: Dispatch<SetStateAction<FoundSummary>>,
): () => void {
  let isCurrent = true
  const show = (part: Partial<FoundSummary>) =>
    isCurrent && setLatest((last) => ({ ...withoutError(last, revision), ...part }))
  show({})
  api
    .getConversationSummary(conversationId)
    .then((summary) => show({ summary }))
    .catch((e: Error) => show({ error: e.message }))
  return () => {
    isCurrent = false
  }
}

/** The last summary of the same revision stays on the screen until the new answer. */
const withoutError = ({ revision, summary }: FoundSummary, asked: SummaryRevision): FoundSummary => ({
  revision: asked,
  summary: revision === asked ? summary : null,
  error: null,
})
