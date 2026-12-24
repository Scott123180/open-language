import type { CSSProperties, KeyboardEvent } from 'react'
import { useChatInput, type ChatInput } from '../../hooks/chat/useChatInput'
import type { RoleplayTurns } from '../../hooks/chat/useRoleplayTurns'
import { IconMessageCircle } from '../shared/icons'
import RecordButton from './RecordButton'

interface ChatFooterProps {
  languageCode: string
  turns: RoleplayTurns
  isHelperOpen: boolean
  onToggleHelper: () => void
}

const footerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  padding: '10px 16px',
  borderTop: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
}
const deniedStyle: CSSProperties = {
  fontSize: '0.875rem',
  color: 'var(--color-text-muted)',
  flexShrink: 0,
  maxWidth: '200px',
}
const boxStyle: CSSProperties = {
  flex: 1,
  padding: '10px 14px',
  borderRadius: 'var(--radius-md)',
  border: '1px solid var(--color-border)',
  fontSize: '1rem',
  color: 'var(--color-text)',
  outline: 'none',
}
const sendStyle: CSSProperties = {
  padding: '10px 18px',
  background: 'var(--color-primary)',
  color: 'var(--color-text-on-primary)',
  borderRadius: 'var(--radius-md)',
  fontWeight: 600,
  cursor: 'pointer',
}
const sendOffStyle: CSSProperties = {
  ...sendStyle,
  background: 'var(--color-border)',
  color: 'var(--color-text-muted)',
  cursor: 'not-allowed',
}
const helperStyle: CSSProperties = {
  padding: '0 12px',
  background: 'var(--color-bg)',
  color: 'var(--color-text-muted)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  cursor: 'pointer',
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
}
const helperOpenStyle: CSSProperties = {
  ...helperStyle,
  background: 'var(--color-primary)',
  color: 'var(--color-text-on-primary)',
}

/** Where the learner speaks or types, and opens the expression helper. */
export default function ChatFooter(props: ChatFooterProps) {
  const input = useChatInput(props.languageCode, props.turns)
  const isOff = props.turns.progress.isStreaming || input.isProcessing || input.isRecording
  return (
    <footer style={footerStyle}>
      <Microphone input={input} />
      <MessageField input={input} isOff={isOff} isAwaitingRetry={props.turns.isAwaitingRetry} />
      <SendButton isOff={isOff || !input.text.trim()} onSend={input.submit} />
      <HelperToggle isOpen={props.isHelperOpen} onToggle={props.onToggleHelper} />
    </footer>
  )
}

function Microphone({ input }: { input: ChatInput }) {
  if (input.isMicrophoneDenied) {
    return (
      <p style={deniedStyle} aria-live="polite">
        Microphone access was denied. You can still type your responses below.
      </p>
    )
  }
  return (
    <RecordButton
      isRecording={input.isRecording}
      isProcessing={input.isProcessing}
      onStartRecording={input.startRecording}
      onStopRecording={input.stopRecording}
    />
  )
}

interface MessageFieldProps {
  input: ChatInput
  isOff: boolean
  isAwaitingRetry: boolean
}

function MessageField({ input, isOff, isAwaitingRetry }: MessageFieldProps) {
  const sendOnEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || e.shiftKey) return
    e.preventDefault()
    void input.submit()
  }
  const background = isOff ? 'var(--color-bg)' : 'var(--color-surface)'
  return (
    <input
      type="text"
      aria-label="Type a message"
      value={input.text}
      onChange={(e) => input.setText(e.target.value)}
      onKeyDown={sendOnEnter}
      disabled={isOff}
      placeholder={isAwaitingRetry ? 'Try again…' : 'Type a message…'}
      style={{ ...boxStyle, background }}
    />
  )
}

function SendButton({ isOff, onSend }: { isOff: boolean; onSend: () => void }) {
  return (
    <button
      onClick={onSend}
      disabled={isOff}
      aria-label="Send message"
      style={isOff ? sendOffStyle : sendStyle}
    >
      Send ↑
    </button>
  )
}

function HelperToggle({ isOpen, onToggle }: { isOpen: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      aria-label={isOpen ? 'Close expression helper' : 'Open expression helper'}
      title="Expression Helper"
      style={isOpen ? helperOpenStyle : helperStyle}
    >
      <IconMessageCircle size={18} />
    </button>
  )
}
