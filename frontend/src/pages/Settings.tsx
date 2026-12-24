import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { IconArrowLeft } from '../components/shared/icons'
import SettingsForm from '../components/settings/SettingsForm'
import { useSettingsForm } from '../components/settings/useSettingsForm'

const pageStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  padding: '40px 16px',
  gap: '24px',
  minHeight: '100vh',
  background: 'var(--color-bg)',
}

/** Layout only: the form's state lives in useSettingsForm, each section in its own component. */
export default function Settings() {
  const form = useSettingsForm()
  return (
    <main style={pageStyle}>
      <h1 style={{ fontSize: '1.75rem', fontWeight: 700 }}>Settings</h1>
      <Link to="/" className="back-link" style={{ alignSelf: 'flex-start' }}>
        <IconArrowLeft size={14} /> Back to Home
      </Link>
      {form.isLoading && <p aria-live="polite">Loading settings…</p>}
      {!form.isLoading && <SettingsForm form={form} />}
    </main>
  )
}
