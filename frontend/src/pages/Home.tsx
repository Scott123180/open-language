import { useState, type CSSProperties } from 'react'
import CustomScenarioSection from '../components/home/CustomScenarioSection'
import HomeHeader from '../components/home/HomeHeader'
import PracticeLanguageNote from '../components/home/PracticeLanguageNote'
import ScenarioSection from '../components/home/ScenarioSection'
import ErrorBanner from '../components/shared/ErrorBanner'

const pageStyle: CSSProperties = {
  minHeight: '100vh',
  background: 'var(--color-bg)',
  display: 'flex',
  flexDirection: 'column',
}
const mainStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  padding: '32px 16px',
  gap: '24px',
}

/** Where every practice starts: today's scenario, or the learner's own. */
export default function Home() {
  const [error, setError] = useState<string | null>(null)
  return (
    <div style={pageStyle}>
      <HomeHeader />
      <PracticeLanguageNote />
      <main style={mainStyle}>
        {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
        <ScenarioSection showError={setError} />
        <CustomScenarioSection showError={setError} />
      </main>
    </div>
  )
}
