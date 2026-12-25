import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useTheme } from '../../hooks/useTheme'

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '0 20px',
  height: 'var(--nav-height)',
  borderBottom: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
  position: 'sticky',
  top: 0,
  zIndex: 10,
}
const nameStyle: CSSProperties = {
  fontSize: '1.1rem',
  fontWeight: 700,
  color: 'var(--color-text)',
  letterSpacing: '-0.01em',
}
const navigationStyle: CSSProperties = {
  display: 'flex',
  gap: '8px',
  padding: '10px 20px',
  borderBottom: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
  justifyContent: 'center',
  flexWrap: 'wrap',
}
const PLACES = [
  { path: '/podcasts', name: 'Podcasts' },
  { path: '/history', name: 'Past Chats' },
  { path: '/flashcards', name: 'Flashcards' },
  { path: '/settings', name: 'Settings' },
]

/** The app's name, the theme, and the way to every other screen. */
export default function HomeHeader() {
  return (
    <>
      <header style={headerStyle}>
        <h1 style={nameStyle}>Open Language</h1>
        <ThemeToggle />
      </header>
      <nav aria-label="Main navigation" style={navigationStyle}>
        {PLACES.map(({ path, name }) => (
          <Link key={path} className="nav-pill" to={path}>
            {name}
          </Link>
        ))}
      </nav>
    </>
  )
}

function ThemeToggle() {
  const { preference, setTheme } = useTheme()
  const isDark = preference === 'dark'
  return (
    <button
      className="theme-toggle"
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
    >
      <span aria-hidden="true">{isDark ? '☀' : '☾'}</span>
      {isDark ? 'Light' : 'Dark'}
    </button>
  )
}
