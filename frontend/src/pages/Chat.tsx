import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import RoleplayChat from '../components/chat/RoleplayChat'
import * as api from '../services/api'

/** Loads the conversation and shows its screen. */
export default function Chat() {
  const conversationId = Number(useParams<{ conversationId: string }>().conversationId)
  const conversation = useConversation(conversationId)
  return <RoleplayChat conversationId={conversationId} conversation={conversation} />
}

/** The conversation's language, not the setting's, drives speech and labels (006 FR-009, FR-011). */
function useConversation(conversationId: number): api.Conversation | null {
  const [conversation, setConversation] = useState<api.Conversation | null>(null)
  useEffect(() => {
    api
      .getConversation(conversationId)
      .then(setConversation)
      .catch(() => {
        // The chat still works without its title and language name.
      })
  }, [conversationId])
  return conversation
}
