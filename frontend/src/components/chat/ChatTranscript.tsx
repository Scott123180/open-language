import { useEffect, useRef } from 'react'
import type { ReplyAudio } from '../../hooks/chat/useReplyAudio'
import type { Transcript, TranscriptEntry } from '../../hooks/chat/useTranscript'
import type { TurnProgress } from '../../hooks/chat/useTurnProgress'
import { scrollBehavior } from '../../services/motion'
import FeedbackNote from './FeedbackNote'
import MessageBubble from './MessageBubble'
import TurnStatusIndicator from './TurnStatusIndicator'

interface ChatTranscriptProps {
  conversationId: number
  transcript: Transcript
  progress: TurnProgress
  audio: ReplyAudio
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
      {transcript.entries.map((entry, index) => (
        <Message key={entry.key} entry={entry} index={index} {...props} />
      ))}
      <TurnStatusIndicator status={progress.status} />
      {isConnecting && <Connecting />}
      <div ref={endRef} />
    </section>
  )
}

interface MessageProps extends ChatTranscriptProps {
  entry: TranscriptEntry
  index: number
}

function Message({ entry, index, conversationId, transcript, audio }: MessageProps) {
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
      precedingMessage={transcript.entries[index - 1]?.content}
      {...playback(entry, audio)}
    >
      {notesUnder(entry, transcript)}
    </MessageBubble>
  )
}

/** Nothing at all without notes: the bubble leaves room for any child it is given. */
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
