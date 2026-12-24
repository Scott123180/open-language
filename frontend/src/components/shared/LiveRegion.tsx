import type { Announcement } from '../../hooks/useAnnouncement'
import { visuallyHiddenStyle } from './visuallyHidden'

/** A screen's one polite live region. The key makes a new node, so equal texts are read again. */
export default function LiveRegion({ announcement }: { announcement: Announcement | null }) {
  return (
    <div aria-live="polite" style={visuallyHiddenStyle}>
      {announcement && <span key={announcement.id}>{announcement.text}</span>}
    </div>
  )
}
