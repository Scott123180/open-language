import { useSyncExternalStore } from 'react'

/** Below this, the chat header has no room for the level beside the names and End Chat. */
const NARROW = '(max-width: 480px)'

const query = (): MediaQueryList | null =>
  typeof window.matchMedia === 'function' ? window.matchMedia(NARROW) : null

function onChange(notify: () => void): () => void {
  const width = query()
  width?.addEventListener('change', notify)
  return () => width?.removeEventListener('change', notify)
}

/** True on a phone that is held upright. */
export function useIsNarrow(): boolean {
  return useSyncExternalStore(onChange, () => query()?.matches ?? false)
}
