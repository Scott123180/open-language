import { useEffect, useState } from 'react'
import * as api from '../../services/api'

export interface CurrentScenario {
  scenario: api.Scenario | null
  isLoading: boolean
  isRefreshing: boolean
  refresh: () => Promise<void>
}

/** Today's scenario, or another one. `showError` gets null when a new request begins. */
export function useCurrentScenario(showError: (message: string | null) => void): CurrentScenario {
  const [scenario, setScenario] = useState<api.Scenario | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  useEffect(() => {
    api
      .getCurrentScenario()
      .then(setScenario)
      .catch((error: Error) => showError(error.message))
      .finally(() => setIsLoading(false))
    // Once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const findAnother = () => api.getNextScenario(scenario?.id).then(setScenario)
  return { scenario, isLoading, ...useRefresh(findAnother, showError) }
}

function useRefresh(findAnother: () => Promise<void>, showError: (message: string | null) => void) {
  const [isRefreshing, setIsRefreshing] = useState(false)
  const refresh = async () => {
    setIsRefreshing(true)
    showError(null)
    await findAnother().catch((error: Error) => showError(error.message))
    setIsRefreshing(false)
  }
  return { isRefreshing, refresh }
}
