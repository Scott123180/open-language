import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type RefObject } from 'react'
import { MISHEARD_NOTE, type MessageBoxControl } from '../../hooks/chat/useMessageBox'
import { IconMessageCircle } from '../shared/icons'
import { REDOING } from '../../hooks/chat/useRedo'
import ComposerStrip from './ComposerStrip'
import RecordButton from './RecordButton'
import RecordingBars from './RecordingBars'

interface ComposerProps {
  box: MessageBoxControl
  /** True while nothing can be sent, such as while a reply arrives. */
  isOff: boolean
  /** Guided practice: there is nothing to say now, also not aloud. */
  isMicrophoneOff?: boolean
  /** Guided practice: what was just said is being checked. */
  isMicrophoneBusy?: boolean
  /** The learner can prepare words, but not send them yet. */
  isSendOff?: boolean
  isAwaitingRetry: boolean
  isHelperOpen: boolean
  onToggleHelper: () => void
  /** Set while the last message is being redone. Without `onCancel`, it is being sent. */
  redo?: { onCancel?: () => void }
}

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--space-2)',
  padding: '10px var(--space-4)',
  borderTop: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
}
const deniedStyle: CSSProperties = {
  flexShrink: 0,
  maxWidth: '200px',
  fontSize: 'var(--text-sm)',
  color: 'var(--color-text-muted)',
}
const fieldStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: '44px',
  padding: '10px var(--space-3)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  color: 'var(--color-text)',
  font: 'inherit',
}
/**
 * Words that the app put here are waiting to be looked at. All of the border, not only its colour:
 * React would take the colour away with this style, and not bring back the one of the field.
 */
const readyStyle: CSSProperties = {
  border: '1px solid var(--color-primary)',
  boxShadow: '0 0 0 3px var(--color-primary-subtle)',
}
const sendStyle: CSSProperties = {
  flexShrink: 0,
  padding: '0 var(--space-4)',
  background: 'var(--color-primary)',
  color: 'var(--color-text-on-primary)',
  borderRadius: 'var(--radius-md)',
  fontWeight: 'var(--weight-semibold)',
}
const sendOffStyle: CSSProperties = {
  ...sendStyle,
  background: 'var(--color-border)',
  color: 'var(--color-text-muted)',
  cursor: 'not-allowed',
}
const helperStyle: CSSProperties = {
  flexShrink: 0,
  padding: '0 var(--space-3)',
  background: 'transparent',
  color: 'var(--color-text-muted)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
}
const helperOpenStyle: CSSProperties = {
  ...helperStyle,
  background: 'var(--color-primary-subtle)',
  color: 'var(--color-primary-text)',
}

/** Where the learner speaks or types: the same in role-play and podcasts (012 FR-011, FR-012). */
export default function Composer(props: ComposerProps) {
  const { box } = props
  const isOff = props.isOff || box.isTranscribing || box.isRecording
  return (
    <div>
      <Notes box={box} redo={props.redo} />
      <div style={rowStyle}>
        <Microphone box={box} isOff={props.isMicrophoneOff} isBusy={props.isMicrophoneBusy} />
        <MessageArea box={box} isOff={isOff} isAwaitingRetry={props.isAwaitingRetry} />
        <SendButton isOff={isOff || props.isSendOff || !box.text.trim()} onSend={box.submit} />
        <HelperToggle isOpen={props.isHelperOpen} onToggle={props.onToggleHelper} />
      </div>
    </div>
  )
}

/** One strip for both: what the box is used for, and that its words are unsure. */
function Notes({ box, redo }: Pick<ComposerProps, 'box' | 'redo'>) {
  const note = box.isUnsure && !box.isRecording ? MISHEARD_NOTE : undefined
  if (redo) return <ComposerStrip text={REDOING} note={note} onCancel={redo.onCancel} />
  return note ? <ComposerStrip text={note} /> : null
}

interface MicrophoneProps {
  box: MessageBoxControl
  isOff?: boolean
  isBusy?: boolean
}

function Microphone({ box, isOff, isBusy = false }: MicrophoneProps) {
  if (box.isMicrophoneDenied) {
    return (
      <p style={deniedStyle} aria-live="polite">
        Microphone access was denied. You can still type your responses below.
      </p>
    )
  }
  return (
    <RecordButton
      isRecording={box.isRecording}
      isProcessing={box.isTranscribing || isBusy}
      isOff={isOff}
      onStartRecording={box.startRecording}
      onStopRecording={box.stopRecording}
    />
  )
}

type MessageAreaProps = Pick<ComposerProps, 'box' | 'isOff' | 'isAwaitingRetry'>

/** The box, or moving bars while the learner speaks. */
function MessageArea(props: MessageAreaProps) {
  const field = useWantedFocus(props.box, props.isOff)
  return props.box.isRecording ? <RecordingBars /> : <MessageField {...props} field={field} />
}

interface MessageFieldProps extends MessageAreaProps {
  field: RefObject<HTMLInputElement>
}

function MessageField({ box, isOff, isAwaitingRetry, field }: MessageFieldProps) {
  const background = isOff ? 'var(--color-bg)' : 'var(--color-surface)'
  return (
    <input
      ref={field}
      type="text"
      aria-label="Type a message"
      value={box.text}
      onChange={(e) => box.setText(e.target.value)}
      onKeyDown={(e) => isSendKey(e) && box.submit()}
      disabled={isOff}
      placeholder={isAwaitingRetry ? 'Try again…' : 'Type a message…'}
      style={{ ...fieldStyle, ...(box.hasAppText && readyStyle), background }}
    />
  )
}

/** An Enter that only accepts letters from an input method does not send them. */
const isSendKey = ({ key, shiftKey, nativeEvent }: KeyboardEvent) =>
  key === 'Enter' && !shiftKey && !nativeEvent.isComposing

/** Moves focus to the box once it is wanted, as soon as the box can take it (012 FR-003). */
function useWantedFocus(box: MessageBoxControl, isOff: boolean): RefObject<HTMLInputElement> {
  const field = useRef<HTMLInputElement>(null)
  const { isFocusWanted, markFocused } = box
  useEffect(() => {
    if (isOff || !isFocusWanted) return
    field.current?.focus()
    markFocused()
  }, [isFocusWanted, isOff, markFocused])
  return field
}

function SendButton({ isOff, onSend }: { isOff: boolean; onSend: () => void }) {
  return (
    <button
      type="button"
      onClick={onSend}
      disabled={isOff}
      aria-label="Send message"
      style={isOff ? sendOffStyle : sendStyle}
    >
      Send
    </button>
  )
}

function HelperToggle({ isOpen, onToggle }: { isOpen: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={isOpen ? 'Close expression helper' : 'Open expression helper'}
      title="Expression Helper"
      style={isOpen ? helperOpenStyle : helperStyle}
    >
      <IconMessageCircle size={18} />
    </button>
  )
}
