import { useState, type CSSProperties } from 'react'
import { useEndChat } from '../../hooks/chat/useEndChat'
import type { ReplyAudio } from '../../hooks/chat/useReplyAudio'
import { useRoleplay, type Roleplay } from '../../hooks/chat/useRoleplay'
import type { Conversation } from '../../services/api'
import AudioPlayer from '../shared/AudioPlayer'
import ErrorBanner from '../shared/ErrorBanner'
import LiveRegion from '../shared/LiveRegion'
import ChatHeader from './ChatHeader'
import ChatTranscript from './ChatTranscript'
import Composer from './Composer'
import ExpressionHelperPanel from './ExpressionHelperPanel'
import SuggestedResponsePanel from './SuggestedResponsePanel'
import SummaryBar from './SummaryBar'
import VoiceUnavailableNotice from './VoiceUnavailableNotice'

interface RoleplayChatProps {
  conversationId: number
  /** Null while it loads, or if it could not be loaded: the chat works without it. */
  conversation: Conversation | null
}

const screenStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  height: '100vh',
  background: 'var(--color-bg)',
}

/** A role-play conversation: the partner speaks, and the learner answers freely. */
export default function RoleplayChat({ conversationId, conversation }: RoleplayChatProps) {
  const chat = useRoleplay(conversationId, conversation)
  const { language, turns } = chat
  const endChat = useEndChat(conversationId, chat.stop)
  const languageName = language.targetName
  return (
    <main style={screenStyle}>
      <ChatHeader conversation={conversation} languageName={languageName} onEndChat={endChat} />
      <SummaryBar conversationId={conversationId} revision={turns.revision} />
      <TurnError chat={chat} />
      <VoiceUnavailableNotice message={language.voiceUnavailableMessage} />
      <Lines chat={chat} />
      <AnswerArea chat={chat} />
      <ReplyPlayer audio={chat.audio} />
      <LiveRegion announcement={chat.announcer.announcement} />
    </main>
  )
}

function TurnError({ chat }: { chat: Roleplay }) {
  const { error, clearError } = chat.turns.progress
  if (!error) return null
  const retry = chat.redo.checkAgain ?? undefined
  return (
    <div style={{ padding: '8px 16px' }}>
      <ErrorBanner message={error} onDismiss={clearError} onRetry={retry} />
    </div>
  )
}

function Lines({ chat }: { chat: Roleplay }) {
  return (
    <ChatTranscript
      conversationId={chat.conversationId}
      transcript={chat.transcript}
      progress={chat.turns.progress}
      audio={chat.audio}
      redo={chat.redo}
      isRedoOffered={chat.isRedoOffered}
    />
  )
}

/** Everything the learner answers with: suggestions, the expression helper and the message box. */
function AnswerArea({ chat }: { chat: Roleplay }) {
  const [isHelperOpen, setIsHelperOpen] = useState(false)
  return (
    <>
      <Suggestions chat={chat} />
      {isHelperOpen && <Helper chat={chat} onClose={() => setIsHelperOpen(false)} />}
      {chat.turns.progress.hasOpened && (
        <footer>
          <MessageComposer
            chat={chat}
            isHelperOpen={isHelperOpen}
            onToggleHelper={() => setIsHelperOpen((isOpen) => !isOpen)}
          />
        </footer>
      )}
    </>
  )
}

interface MessageComposerProps {
  chat: Roleplay
  isHelperOpen: boolean
  onToggleHelper: () => void
}

function MessageComposer({ chat, ...helper }: MessageComposerProps) {
  const { box, redo, turns } = chat
  return (
    <Composer
      box={box}
      isOff={turns.progress.isStreaming}
      isAwaitingRetry={turns.isAwaitingRetry}
      redo={redo.isOpen ? { onCancel: redo.isSending ? undefined : redo.cancel } : undefined}
      {...helper}
    />
  )
}

function Suggestions({ chat }: { chat: Roleplay }) {
  const { entries } = chat.transcript
  return (
    <SuggestedResponsePanel
      conversationId={chat.conversationId}
      isDisabled={chat.turns.progress.isStreaming}
      lastMessageId={entries[entries.length - 1]?.id}
    />
  )
}

function Helper({ chat, onClose }: { chat: Roleplay; onClose: () => void }) {
  return (
    <ExpressionHelperPanel
      conversationId={chat.conversationId}
      targetName={chat.language.targetName}
      nativeName={chat.language.nativeName}
      onClose={onClose}
    />
  )
}

function ReplyPlayer({ audio }: { audio: ReplyAudio }) {
  return (
    <AudioPlayer src={audio.source} autoPlay playbackRate={audio.rate} onEnded={audio.markEnded} />
  )
}
