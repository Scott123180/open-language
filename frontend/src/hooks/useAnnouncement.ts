import { useCallback, useState } from 'react'

export interface Announcement {
  /** New each time, so the same words are announced again. */
  id: number
  text: string
}

export interface Announcer {
  announcement: Announcement | null
  announce: (text: string) => void
}

/** What a screen's live region says last. */
export function useAnnouncement(): Announcer {
  const [announcement, setAnnouncement] = useState<Announcement | null>(null)
  const announce = useCallback(
    (text: string) => setAnnouncement((last) => ({ id: (last?.id ?? 0) + 1, text })),
    []
  )
  return { announcement, announce }
}
