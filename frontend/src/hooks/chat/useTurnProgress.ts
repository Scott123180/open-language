import { useState } from 'react'
import type { TurnStatus } from '../../components/chat/TurnStatusIndicator'

export interface TurnProgress {
  /** True from asking for a line until it is complete, or has failed. */
  isStreaming: boolean
  /** True once the conversation can be answered: resumed, opened, or the opening failed. */
  hasOpened: boolean
  status: TurnStatus
  error: string | null
  showError: (message: string) => void
  clearError: () => void
  begin: (status: TurnStatus) => void
  markReplying: () => void
  settle: () => void
  fail: (message: string) => void
}

const NOT_STARTED = { isStreaming: false, hasOpened: false, status: 'idle' as TurnStatus }
const SETTLED = { ...NOT_STARTED, hasOpened: true }

/** Where the current turn is, and the last error. */
export function useTurnProgress(): TurnProgress {
  const [turn, setTurn] = useState(NOT_STARTED)
  const [error, setError] = useState<string | null>(null)
  return {
    ...turn,
    error,
    showError: setError,
    clearError: () => setError(null),
    begin: (status) => setTurn((current) => ({ ...current, isStreaming: true, status })),
    markReplying: () => setTurn((current) => ({ ...current, status: 'replying' })),
    settle: () => setTurn(SETTLED),
    fail: (message) => {
      setError(message)
      setTurn(SETTLED)
    },
  }
}
