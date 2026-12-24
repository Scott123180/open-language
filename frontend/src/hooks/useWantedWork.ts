import { useCallback, useEffect, useRef } from 'react'

export interface WantedWork {
  /** Starts work that takes time, and returns whether its result is still wanted. */
  begin: () => () => boolean
  cancel: () => void
}

/** Work is no longer wanted once it is cancelled, begun again, or the learner has left. */
export function useWantedWork(): WantedWork {
  const latest = useRef(0)
  const cancel = useCallback(() => {
    latest.current += 1
  }, [])
  useEffect(() => cancel, [cancel])
  const begin = () => {
    cancel()
    const started = latest.current
    return () => started === latest.current
  }
  return { begin, cancel }
}
