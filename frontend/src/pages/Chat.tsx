import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import ConversationLoading from '../components/chat/ConversationLoading'
import RoleplayChat from '../components/chat/RoleplayChat'
import GuidedChat from '../components/guided/GuidedChat'
import * as api from '../services/api'
import { CONNECTION_LOST } from '../services/connection'

/** Loads the conversation, and then shows the screen for its kind. */
export default function Chat() {
  const conversationId = Number(useParams<{ conversationId: string }>().conversationId)
  const { conversation, error, load } = useConversation(conversationId)
  if (!conversation) {
    return <ConversationLoading conversationId={conversationId} error={error} onRetry={load} />
  }
  if (conversation.is_guided) return <GuidedChat key={conversationId} conversation={conversation} />
  return <RoleplayChat conversationId={conversationId} conversation={conversation} />
}

interface LoadedConversation {
  /** The one that was asked for, which may not be the one on the screen now. */
  id: number
  conversation: api.Conversation | null
  error: string | null
}

const NOT_LOADED = { conversation: null, error: null }

/** The conversation's language, not the setting's, drives speech and labels (006 FR-009, FR-011). */
function useConversation(conversationId: number) {
  const [loaded, setLoaded] = useState<LoadedConversation | null>(null)
  const load = useCallback(() => {
    let isCurrent = true
    const show = (found: Partial<LoadedConversation>) =>
      isCurrent && setLoaded({ ...NOT_LOADED, ...found, id: conversationId })
    show({})
    api
      .getConversation(conversationId)
      .then((conversation) => show({ conversation }))
      .catch((error: Error) => show({ error: reasonOf(error) }))
    return () => {
      isCurrent = false
    }
  }, [conversationId])
  useEffect(load, [load])
  return { ...(loaded?.id === conversationId ? loaded : NOT_LOADED), load }
}

/** `fetch` fails with a TypeError when no answer came. */
const reasonOf = (error: Error): string =>
  error instanceof TypeError ? CONNECTION_LOST : error.message
