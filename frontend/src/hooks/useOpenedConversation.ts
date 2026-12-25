import { useState } from 'react'
import * as api from '../services/api'

export interface OpenedConversation {
  /** The one that is open, if any. */
  openedId: number | null
  loadingId: number | null
  /** What has been loaded so far, by conversation. */
  messages: Record<number, api.Message[]>
  toggle: (id: number) => Promise<void>
}

/** Which past conversation is open. Its messages are loaded once. */
export function useOpenedConversation(): OpenedConversation {
  const [openedId, setOpenedId] = useState<number | null>(null)
  const [loadingId, setLoadingId] = useState<number | null>(null)
  const [messages, setMessages] = useState<Record<number, api.Message[]>>({})
  const load = async (id: number) => {
    setLoadingId(id)
    try {
      const loaded = await api.getMessages(id)
      setMessages((known) => ({ ...known, [id]: loaded }))
    } finally {
      setLoadingId(null)
    }
  }
  const toggle = async (id: number) => {
    setOpenedId(openedId === id ? null : id)
    if (openedId !== id && !messages[id]) await load(id)
  }
  return { openedId, loadingId, messages, toggle }
}
