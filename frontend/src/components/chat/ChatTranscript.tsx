import type { CSSProperties, ReactNode, RefObject } from 'react'
import { useLineInView } from '../../hooks/chat/useLineInView'
import type { ReplyAudio } from '../../hooks/chat/useReplyAudio'
import type { RedoOffer } from '../../hooks/chat/useRedo'
import {
  isStaying,
  latestLearnerLine,
  type Transcript,
  type TranscriptEntry,
} from '../../hooks/chat/useTranscript'
import type { TurnProgress } from '../../hooks/chat/useTurnProgress'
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

/** Every message in order, with its notes and learning tools. */
export default function ChatTranscript(props: ChatTranscriptProps) {
  const { transcript, progress, below, children } = props
  const isConnecting = progress.isStreaming && transcript.entries.length === 0
  // A new version that is being checked stands at the end.
  const isRedoing = props.redo?.isOpen === true && !children
  const { endRef, ...redoRefs } = useLineInView(isRedoing, [transcript.entries, below])
  return (
    <section aria-label="Chat messages" style={below ? sharedStyle : transcriptStyle}>
      <Lines {...props} {...redoRefs} />
      {children}
      <TurnStatusIndicator status={progress.status} />
      {isConnecting && <Connecting />}
      <div ref={endRef} />
    </section>
  )
}

interface LinesProps extends ChatTranscriptProps {
  redoButtonRef: RefObject<HTMLButtonElement>
  redoneRef: RefObject<HTMLDivElement>
}

function Lines({ redoneRef, ...props }: LinesProps) {
  const { entries, dropLeaving } = props.transcript
  const latest = latestLearnerIndex(props.transcript)
  const lines = entries.map((entry, index) => (
    <ExchangeMotion
      key={entry.key}
      state={exchangeState(entry, index >= latest && props.redo?.isOpen === true)}
      lineRef={index === latest ? redoneRef : undefined}
      onGone={dropLeaving}
    >
      <Message entry={entry} index={index} {...props} />
    </ExchangeMotion>
  ))
  return <>{lines}</>
}

interface MessageProps extends Omit<LinesProps, 'redoneRef'> {
  entry: TranscriptEntry
  index: number
}

/** A redo is about this message and everything after it. */
function latestLearnerIndex({ entries }: Transcript): number {
  const latestId = latestLearnerLine(entries)?.id
  return entries.findIndex(({ id, role }) => role === 'user' && id === latestId)
}

function exchangeState({ status }: TranscriptEntry, isRedone: boolean): ExchangeState {
  if (status === 'leaving') return 'leaving'
  return isRedone ? 'dimmed' : 'still'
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

function redoUnder({ entry, transcript, redo, isRedoOffered, redoButtonRef }: MessageProps) {
  const isLatest = entry.id != null && entry.id === latestLearnerLine(transcript.entries)?.id
  if (!redo || !isRedoOffered || !isLatest) return undefined
  return (
    <div style={{ textAlign: 'right' }}>
      <RedoButton
        buttonRef={redoButtonRef}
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
