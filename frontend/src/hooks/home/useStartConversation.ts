import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { ConversationKind } from '../../components/scenario/StartChoices'
import * as api from '../../services/api'

/** A ready-made scenario, or null and the learner's own. */
type Scene = [scenarioId: string | null, customPrompt?: string]

export interface ConversationStart {
  /** The kind that is on its way, if any. */
  starting: ConversationKind | null
  onStart: (kind: ConversationKind) => void
}

const CREATORS = {
  roleplay: (...scene: Scene) => api.createConversation(...scene),
  guided: (...scene: Scene) => api.createGuidedConversation(...scene),
}

/** Creates a conversation and opens it. `showError` gets null when a new request begins. */
export function useStartConversation(
  showError: (message: string | null) => void
): (...scene: Scene) => ConversationStart {
  const navigate = useNavigate()
  const [starting, setStarting] = useState<ConversationKind | null>(null)
  const start = async (kind: ConversationKind, scene: Scene) => {
    setStarting(kind)
    showError(null)
    await CREATORS[kind](...scene).then(
      ({ id }) => navigate(`/chat/${id}`),
      (error: Error) => showError(error.message)
    )
    setStarting(null)
  }
  return (...scene) => ({ starting, onStart: (kind) => void start(kind, scene) })
}
