import { useEffect, useRef } from 'react'
import * as api from '../../services/api'
import { failTurn, finishTurn, showToken, type TurnScreen } from './turnScreen'

/**
 * Resumes a conversation that already has messages, and opens an empty one: a saved
 * conversation is never opened again (003 R8). Returns a way to stop listening to the opening.
 */
export function useConversationStart(conversationId: number, screen: TurnScreen): () => void {
  const opening = useRef<AbortController | null>(null)
  const startedFor = useRef<number | null>(null)
  useEffect(() => {
    if (startedFor.current === conversationId) return
    startedFor.current = conversationId
    opening.current = new AbortController()
    void startConversation(conversationId, screen, opening.current.signal)
    // Once per conversation, whatever else the screen renders for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId])
  return () => opening.current?.abort()
}

async function startConversation(
  conversationId: number,
  screen: TurnScreen,
  signal: AbortSignal
): Promise<void> {
  screen.progress.begin('replying')
  const saved = await api.getMessages(conversationId).catch(() => [] as api.Message[])
  if (signal.aborted) return
  void restoreFeedback(conversationId, screen)
  if (saved.length > 0) resume(conversationId, screen, saved)
  else openConversation(conversationId, screen, signal)
}

function resume(conversationId: number, screen: TurnScreen, saved: api.Message[]): void {
  void api.warmSession(conversationId)
  screen.transcript.restore(saved)
  screen.progress.settle()
}

async function restoreFeedback(conversationId: number, screen: TurnScreen): Promise<void> {
  try {
    const saved = await api.getConversationFeedback(conversationId)
    screen.transcript.restoreNotes(saved.feedback)
    screen.setIsAwaitingRetry(saved.awaiting_retry)
  } catch {
    // Feedback is added context; a transcript without it is still usable.
  }
}

function openConversation(conversationId: number, screen: TurnScreen, signal: AbortSignal): void {
  const unlessStopped =
    <T>(handle: (value: T) => void) =>
    (value: T) => {
      if (!signal.aborted) handle(value)
    }
  screen.transcript.startOpening()
  void api.streamChatOpen(
    conversationId,
    unlessStopped((token) => showToken(token, screen)),
    unlessStopped(({ message_id }) => finishTurn(message_id, screen)),
    unlessStopped((message) => failTurn(message, screen))
  )
}
