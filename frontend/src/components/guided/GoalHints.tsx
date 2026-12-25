import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react'
import type { GuidedGoal } from '../../services/guidedApi'
import { COULD_START, ONE_WAY, type HintOffer } from '../../services/guidedHints'
import { scrollBehavior } from '../../services/motion'
import { IconVolume } from '../shared/icons'

export interface CardLanguages {
  /** Codes, for the browser and for screen readers. */
  native: string
  target: string
}

interface GoalHintsProps {
  goal: GuidedGoal
  offer: HintOffer
  languages: CardLanguages
  onOpen: () => void
  /** Undefined without a voice for the practice language. */
  onListen?: () => void
  /** While the learner records: the microphone would hear it. */
  isListenOff?: boolean
}

/** Only this part of the card scrolls, so that the goal and the message box stay in sight. */
const hintsStyle: CSSProperties = { minHeight: '48px', overflowY: 'auto' }
const messageStyle: CSSProperties = { flexShrink: 0 }
const hintStyle: CSSProperties = {
  padding: 'var(--space-2) 0',
  borderTop: '1px solid var(--color-border)',
  fontSize: '15px',
}
const wordsStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'auto 1fr',
  gap: 'var(--space-1) var(--space-4)',
}
const strongStyle: CSSProperties = { fontWeight: 'var(--weight-semibold)' }
const mutedStyle: CSSProperties = { color: 'var(--color-text-muted)' }
const phraseStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 'var(--space-2)',
}
const buttonStyle: CSSProperties = {
  alignSelf: 'flex-start',
  flexShrink: 0,
  padding: '0 var(--space-1)',
  background: 'none',
  border: 'none',
  color: 'var(--color-text)',
  fontSize: '15px',
  fontWeight: 'var(--weight-semibold)',
}
const offStyle: CSSProperties = { ...buttonStyle, opacity: 0.5, cursor: 'not-allowed' }
const listenStyle: CSSProperties = {
  ...buttonStyle,
  alignSelf: 'center',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
}

/** Help for one goal, one step at a time, and never unasked (012 FR-046 to FR-051). */
export default function GoalHints(props: GoalHintsProps) {
  const { goal, offer, onOpen } = props
  const openedBefore = useRef(goal.hints_opened)
  return (
    <>
      {goal.hints_opened > 0 && <OpenedHints {...props} openedBefore={openedBefore.current} />}
      {offer.message && (
        <p style={{ ...messageStyle, ...(offer.isWaiting && mutedStyle) }}>{offer.message}</p>
      )}
      {offer.label && <HintButton label={offer.label} isOff={offer.isOff} onOpen={onOpen} />}
    </>
  )
}

interface HintButtonProps {
  label: string
  isOff: boolean
  onOpen: () => void
}

/** Not `disabled` when it is off: that would take focus away from it. */
function HintButton({ label, isOff, onOpen }: HintButtonProps) {
  return (
    <button
      type="button"
      aria-disabled={isOff}
      onClick={isOff ? undefined : onOpen}
      style={isOff ? offStyle : buttonStyle}
    >
      {label}
    </button>
  )
}

interface OpenedHintsProps extends GoalHintsProps {
  /** How many were open when the goal appeared. They do not move. */
  openedBefore: number
}

function OpenedHints({ goal, languages, openedBefore, ...listening }: OpenedHintsProps) {
  const { words, start, phrase } = goal.hints
  const region = useNewestInSight(goal.hints_opened)
  return (
    <div ref={region} role="group" aria-label="Hints" tabIndex={0} style={hintsStyle}>
      <KeyWords words={words} languages={languages} isNew={openedBefore < 1} />
      {start && (
        <Hint isNew={openedBefore < 2}>
          {COULD_START} <Said text={start} language={languages.target} />
        </Hint>
      )}
      {phrase && (
        <Hint isNew={openedBefore < 3}>
          <FullPhrase phrase={phrase} language={languages.target} {...listening} />
        </Hint>
      )}
    </div>
  )
}

function Hint({ isNew, children }: { isNew: boolean; children: ReactNode }) {
  return (
    <div className={isNew ? 'motion-open' : undefined} style={hintStyle}>
      {children}
    </div>
  )
}

/** A new hint may be below the part that shows. */
function useNewestInSight(opened: number): RefObject<HTMLDivElement> {
  const region = useRef<HTMLDivElement>(null)
  const lastOpened = useRef(opened)
  useEffect(() => {
    if (opened > lastOpened.current) {
      region.current?.scrollTo({ top: region.current.scrollHeight, behavior: scrollBehavior() })
    }
    lastOpened.current = opened
  }, [opened])
  return region
}

interface KeyWordsProps {
  words: GuidedGoal['hints']['words']
  languages: CardLanguages
  isNew: boolean
}

function KeyWords({ words, languages, isNew }: KeyWordsProps) {
  return (
    <Hint isNew={isNew}>
      <dl style={wordsStyle}>
        {words.map(({ word, meaning }) => (
          <div key={word} style={{ display: 'contents' }}>
            <dt lang={languages.target} style={strongStyle}>
              {word}
            </dt>
            <dd lang={languages.native} style={{ ...mutedStyle, margin: 0 }}>
              {meaning}
            </dd>
          </div>
        ))}
      </dl>
    </Hint>
  )
}

const Said = ({ text, language }: { text: string; language: string }) => (
  <strong lang={language} style={strongStyle}>
    {text}
  </strong>
)

interface FullPhraseProps extends Pick<GoalHintsProps, 'onListen' | 'isListenOff'> {
  phrase: string
  language: string
}

/** To hear and to say, not to send: nothing puts it in the message box (012 FR-049). */
function FullPhrase({ phrase, language, ...listening }: FullPhraseProps) {
  return (
    <>
      <span style={mutedStyle}>{ONE_WAY}</span>
      <div style={phraseStyle}>
        <Said text={phrase} language={language} />
        <ListenButton {...listening} />
      </div>
    </>
  )
}

function ListenButton({ onListen, isListenOff }: Pick<GoalHintsProps, 'onListen' | 'isListenOff'>) {
  if (!onListen) return null
  const style = isListenOff ? { ...listenStyle, opacity: 0.5 } : listenStyle
  return (
    <button type="button" onClick={onListen} disabled={isListenOff} style={style}>
      <IconVolume size={18} />
      Listen
    </button>
  )
}
