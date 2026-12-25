import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import type { ReplyAudio } from '../../hooks/chat/useReplyAudio'
import type { RedoOffer } from '../../hooks/chat/useRedo'
import {
  isStaying,
  latestLearnerLine,
  type Transcript,
  type TranscriptEntry,
} from '../../hooks/chat/useTranscript'
import type { TurnProgress } from '../../hooks/chat/useTurnProgress'
import { scrollBehavior } from '../../services/motion'
import ExchangeMotion, { type ExchangeState } from './ExchangeMotion'
import FeedbackNote from './FeedbackNote'
import MessageBubble from './MessageBubble'
import RedoButton from './RedoButton'
import TurnStatusIndicator from './TurnStatusIndicator'

interface ChatTranscriptProps {
  conversationId: number
  transcript: Transcript
  progress: Pick<TurnProgress, 'isStreaming' | 'status'>
  audio: ReplyAudio
  redo?: RedoOffer
  isRedoOffered?: boolean
  /** What else stands under a message, or undefined for nothing. */
  markUnder?: (messageId: number) => ReactNode
  /** Names what stands below the lines. When it changes, it may cover the newest one. */
  below?: string
  /** What stands after the last line, but is not part of the conversation. */
  children?: ReactNode
}

const transcriptStyle: CSSProperties = { flex: 1, overflowY: 'auto', padding: '16px' }
/**
 * What stands below may grow, and gives way first when there is no room for both. So some of the
 * newest line stays in sight as long as anything else can shrink.
 */
const sharedStyle: CSSProperties = { ...transcriptStyle, flex: '1 1 96px' }

/** Every message in order, with its notes and learning tools, kept at the newest line. */
export default function ChatTranscript(props: ChatTranscriptProps) {
  const { transcript, progress, below, children } = props
  const isConnecting = progress.isStreaming && transcript.entries.length === 0
  const endRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: scrollBehavior() })
  }, [transcript.entries, below])
  return (
    <section aria-label="Chat messages" style={below ? sharedStyle : transcriptStyle}>
      <Lines {...props} />
      {children}
      <TurnStatusIndicator status={progress.status} />
      {isConnecting && <Connecting />}
      <div ref={endRef} />
    </section>
  )
}

function Lines(props: ChatTranscriptProps) {
  const { entries, dropLeaving } = props.transcript
  const lines = entries.map((entry, index) => (
    <ExchangeMotion key={entry.key} state={exchangeState(entry, index, props)} onGone={dropLeaving}>
      <Message entry={entry} index={index} {...props} />
    </ExchangeMotion>
  ))
  return <>{lines}</>
}

interface MessageProps extends ChatTranscriptProps {
  entry: TranscriptEntry
  index: number
}

/** A redo is about the learner's latest message and everything after it. */
function exchangeState(
  { status }: TranscriptEntry,
  index: number,
  { transcript, redo }: ChatTranscriptProps
): ExchangeState {
  if (status === 'leaving') return 'leaving'
  const latestId = latestLearnerLine(transcript.entries)?.id
  const first = transcript.entries.findIndex(({ id, role }) => role === 'user' && id === latestId)
  return redo?.isOpen && index >= first ? 'dimmed' : 'still'
}

function Message(props: MessageProps) {
  const { entry, index, conversationId, transcript, audio } = props
  const isStreaming = entry.status === 'streaming'
  return (
    <MessageBubble
      role={entry.role}
      content={entry.content}
      messageId={entry.id}
      conversationId={conversationId}
      isStreaming={isStreaming}
      showLearningTools={entry.id != null && !isStreaming}
      isAudioPlaying={audio.isPlaying}
      precedingMessage={contentBefore(index, transcript)}
      {...playback(entry, audio)}
    >
      {underMessage(props)}
    </MessageBubble>
  )
}

const contentBefore = (index: number, { entries }: Transcript): string | undefined =>
  entries.slice(0, index).filter(isStaying).pop()?.content

/** Nothing at all when there is nothing to show: the bubble leaves room for any child it gets. */
function underMessage(props: MessageProps) {
  const { entry, transcript, markUnder } = props
  const notes = notesUnder(entry, transcript)
  const mark = entry.id == null ? undefined : markUnder?.(entry.id)
  const redo = redoUnder(props)
  if (!notes && !mark && !redo) return undefined
  return (
    <>
      {notes}
      {mark}
      {redo}
    </>
  )
}

function redoUnder({ entry, transcript, redo, isRedoOffered }: MessageProps) {
  const isLatest = entry.id != null && entry.id === latestLearnerLine(transcript.entries)?.id
  if (!redo || !isRedoOffered || !isLatest) return undefined
  return (
    <div style={{ textAlign: 'right' }}>
      <RedoButton
        onRedo={redo.open}
        isFocusWanted={redo.isButtonFocusWanted}
        markFocused={redo.markButtonFocused}
      />
    </div>
  )
}

function notesUnder({ id }: TranscriptEntry, { notesByMessage }: Transcript) {
  if (id == null) return undefined
  return notesByMessage[id]?.map((note) => <FeedbackNote key={note.id} note={note} />)
}

/** Only a finished partner line can be played, and only with its voice. */
function playback({ id, role }: TranscriptEntry, audio: ReplyAudio) {
  if (!audio.canSpeak || role !== 'assistant' || id == null) return {}
  return { onReplay: () => audio.replay(id), onPlaySlower: () => audio.playSlower(id) }
}

function Connecting() {
  return (
    <p aria-live="polite" style={{ color: 'var(--color-text-muted)' }}>
      Connecting…
    </p>
  )
}
