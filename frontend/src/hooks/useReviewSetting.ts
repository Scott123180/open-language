import { useEffect, useState } from 'react'
import * as api from '../services/api'

/** Whether speech waits for the learner before it is sent: on, unless switched off (012 FR-009). */
export function useReviewSetting(): boolean {
  const [isOn, setIsOn] = useState(true)
  useEffect(() => {
    api
      .getSettings()
      .then((settings) => setIsOn(settings.review_before_sending ?? true))
      .catch(() => {
        // Review stays on: nothing is sent that the learner has not seen.
      })
  }, [])
  return isOn
}
