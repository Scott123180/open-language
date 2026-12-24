import { useState, type CSSProperties } from 'react'
import { useEndChat } from '../../hooks/chat/useEndChat'
import { useReplyAudio, type ReplyAudio } from '../../hooks/chat/useReplyAudio'
import { useRoleplayTurns, type RoleplayTurns } from '../../hooks/chat/useRoleplayTurns'
import { useTranscript, type Transcript } from '../../hooks/chat/useTranscript'
import type { TurnProgress } from '../../hooks/chat/useTurnProgress'
import type { Conversation } from '../../services/api'
import AudioPlayer from '../shared/AudioPlayer'
import ErrorBanner from '../shared/ErrorBanner'
import ChatFooter from './ChatFooter'
import ChatHeader from './ChatHeader'
import ChatTranscript from './ChatTranscript'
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
  const endChat = useEndChat(conversationId, turns.stop)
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
    </main>
  )
}

interface Roleplay {
  conversationId: number
  language: ConversationLanguage
  audio: ReplyAudio
  transcript: Transcript
  turns: RoleplayTurns
}

function useRoleplay(conversationId: number, conversation: Conversation | null): Roleplay {
  const language = useConversationLanguage(conversation)
  const audio = useReplyAudio(language.isVoiceInstalled)
  const transcript = useTranscript()
  const turns = useRoleplayTurns(conversationId, transcript, audio.speak)
  return { conversationId, language, audio, transcript, turns }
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

/** Everything the learner answers with: suggestions, the expression helper and the footer. */
function AnswerArea({ chat }: { chat: Roleplay }) {
  const [isHelperOpen, setIsHelperOpen] = useState(false)
  return (
    <>
      <Suggestions chat={chat} />
      {isHelperOpen && <Helper chat={chat} onClose={() => setIsHelperOpen(false)} />}
      {chat.turns.progress.hasOpened && (
        <ChatFooter
          languageCode={chat.language.targetCode}
          turns={chat.turns}
          isHelperOpen={isHelperOpen}
          onToggleHelper={() => setIsHelperOpen((isOpen) => !isOpen)}
        />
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
