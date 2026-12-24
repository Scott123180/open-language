import { useEffect, useRef } from 'react'
import type { ReplyAudio } from '../../hooks/chat/useReplyAudio'
import type { Redo } from '../../hooks/chat/useRedo'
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
  progress: TurnProgress
  audio: ReplyAudio
  redo: Redo
  isRedoOffered: boolean
}

/** Every message in order, with its notes and learning tools, kept at the newest line. */
export default function ChatTranscript(props: ChatTranscriptProps) {
  const { transcript, progress } = props
  const isConnecting = progress.isStreaming && transcript.entries.length === 0
  const endRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: scrollBehavior() })
  }, [transcript.entries])
  return (
    <section aria-label="Chat messages" style={{ flex: 1, overflowY: 'auto', padding: '16px' }}>
      <Lines {...props} />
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
  return redo.isOpen && index >= first ? 'dimmed' : 'still'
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

/** Nothing at all without notes or Redo: the bubble leaves room for any child it is given. */
function underMessage({ entry, transcript, redo, isRedoOffered }: MessageProps) {
  const notes = notesUnder(entry, transcript)
  const isLatest = entry.id != null && entry.id === latestLearnerLine(transcript.entries)?.id
  if (!isRedoOffered || !isLatest) return notes
  return (
    <>
      {notes}
      <div style={{ textAlign: 'right' }}>
        <RedoButton
          onRedo={redo.open}
          isFocusWanted={redo.isButtonFocusWanted}
          markFocused={redo.markButtonFocused}
        />
      </div>
    </>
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
