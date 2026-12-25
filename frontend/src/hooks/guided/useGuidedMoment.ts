import { useRef, useState } from 'react'
import { NOTHING_YET, type GuidedMoment } from '../../services/guidedScreen'

export interface GuidedProgress {
  /** As it was rendered. */
  moment: GuidedMoment
  /** As it is now, for work that outlives a render. */
  now: () => GuidedMoment
  change: (next: (moment: GuidedMoment) => GuidedMoment) => void
}

/** Where the guided practice is. */
export function useGuidedMoment(): GuidedProgress {
  const [moment, setMoment] = useState(NOTHING_YET)
  const latest = useRef(moment)
  return {
    moment,
    now: () => latest.current,
    change: (next) => {
      latest.current = next(latest.current)
      setMoment(latest.current)
    },
  }
}
