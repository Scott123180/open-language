import { useNavigate } from 'react-router-dom'
import * as api from '../../services/api'

/** End Chat: stops what is still going on, marks the conversation completed and goes home. */
export function useEndChat(conversationId: number, stop: () => void): () => Promise<void> {
  const navigate = useNavigate()
  return async () => {
    stop()
    try {
      await api.completeConversation(conversationId)
    } catch {
      // Leaving must always work, even if the conversation could not be marked completed.
    }
    navigate('/')
  }
}
