import { useState, type CSSProperties } from 'react'
import { useMessageBox, type MessageBoxControl } from '../../hooks/chat/useMessageBox'
import { useEndChat } from '../../hooks/chat/useEndChat'
import { useReplyAudio, type ReplyAudio } from '../../hooks/chat/useReplyAudio'
import { useRoleplayTurns, type RoleplayTurns } from '../../hooks/chat/useRoleplayTurns'
import { useTranscript, type Transcript } from '../../hooks/chat/useTranscript'
import type { TurnProgress } from '../../hooks/chat/useTurnProgress'
import { useAnnouncement, type Announcer } from '../../hooks/useAnnouncement'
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
import { useConversationLanguage, type ConversationLanguage } from './useConversationLanguage'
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
      <SummaryBar conversationId={conversationId} />
      <TurnError progress={turns.progress} />
      <VoiceUnavailableNotice message={language.voiceUnavailableMessage} />
      <Lines chat={chat} />
      <AnswerArea chat={chat} />
      <ReplyPlayer audio={chat.audio} />
      <LiveRegion announcement={chat.announcer.announcement} />
    </main>
  )
}

interface Roleplay {
  conversationId: number
  language: ConversationLanguage
  audio: ReplyAudio
  transcript: Transcript
  turns: RoleplayTurns
  announcer: Announcer
  box: MessageBoxControl
  /** Ends the opening line and any speech, at once. */
  stop: () => void
}

function useRoleplay(conversationId: number, conversation: Conversation | null): Roleplay {
  const language = useConversationLanguage(conversation)
  const audio = useReplyAudio(language.isVoiceInstalled)
  const transcript = useTranscript()
  const turns = useRoleplayTurns(conversationId, transcript, audio.speak)
  const announcer = useAnnouncement()
  const box = useMessageBox({
    languageCode: language.targetCode,
    send: turns.send,
    showError: turns.progress.showError,
    clearError: turns.progress.clearError,
    announce: announcer.announce,
  })
  const stop = () => {
    turns.stop()
    box.discard()
  }
  return { conversationId, language, audio, transcript, turns, announcer, box, stop }
}

function TurnError({ progress }: { progress: TurnProgress }) {
  if (!progress.error) return null
  return (
    <div style={{ padding: '8px 16px' }}>
      <ErrorBanner message={progress.error} onDismiss={progress.clearError} />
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
          <Composer
            box={chat.box}
            isOff={chat.turns.progress.isStreaming}
            isAwaitingRetry={chat.turns.isAwaitingRetry}
            isHelperOpen={isHelperOpen}
            onToggleHelper={() => setIsHelperOpen((isOpen) => !isOpen)}
          />
        </footer>
      )}
    </>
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
