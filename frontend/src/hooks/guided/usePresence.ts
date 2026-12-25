import { useEffect, useRef, useState } from 'react'

export interface Presence {
  /** The learner pressed End Chat. */
  isEnded: boolean
  /** False once the learner has left or ended the chat. */
  isOpen: () => boolean
  end: () => void
}

/** Whether anyone is still looking, for work that takes seconds. */
export function usePresence(): Presence {
  const [isEnded, setIsEnded] = useState(false)
  const isPresent = useRef(true)
  const hasEnded = useRef(false)
  useEffect(() => {
    // Strict mode leaves and comes back.
    isPresent.current = true
    return () => {
      isPresent.current = false
    }
  }, [])
  const end = () => {
    hasEnded.current = true
    setIsEnded(true)
  }
  return { isEnded, isOpen: () => isPresent.current && !hasEnded.current, end }
}
