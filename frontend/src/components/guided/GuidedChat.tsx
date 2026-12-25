import { useState } from 'react'
import { useEndChat } from '../../hooks/chat/useEndChat'
import { useGuidedPractice, type GuidedPractice } from '../../hooks/guided/useGuidedPractice'
import type { Conversation } from '../../services/api'
import { cardText, type GuidedCard } from '../../services/guidedScreen'
import ChatHeader from '../chat/ChatHeader'
import { chatScreenStyle } from '../chat/chatScreenStyle'
import ChatTranscript from '../chat/ChatTranscript'
import Composer from '../chat/Composer'
import ExpressionHelperPanel from '../chat/ExpressionHelperPanel'
import ReplyPlayer from '../chat/ReplyPlayer'
import SummaryBar from '../chat/SummaryBar'
import VoiceUnavailableNotice from '../chat/VoiceUnavailableNotice'
import ErrorBanner from '../shared/ErrorBanner'
import LiveRegion from '../shared/LiveRegion'
import GoalCard from './GoalCard'
import type { CardLanguages } from './GoalHints'
import GotItAcross from './GotItAcross'

/** Guided practice: the app says what to say, and the learner works out how (012 US3). */
export default function GuidedChat({ conversation }: { conversation: Conversation }) {
  const chat = useGuidedPractice(conversation)
  const endChat = useEndChat(conversation.id, chat.stop)
  const languageName = conversation.target_language_name
  return (
    <main style={chatScreenStyle}>
      <ChatHeader conversation={conversation} languageName={languageName} onEndChat={endChat} />
      <SummaryBar conversationId={conversation.id} />
      <Problem chat={chat} />
      <VoiceUnavailableNotice message={chat.language.voiceUnavailableMessage} />
      <Lines chat={chat} />
      <AnswerArea
        chat={chat}
        languages={{ native: conversation.native_language, target: conversation.target_language }}
      />
      <ReplyPlayer audio={chat.audio} />
      <LiveRegion announcement={chat.announcer.announcement} />
    </main>
  )
}

function Problem({ chat: { error, clearError } }: { chat: GuidedPractice }) {
  if (!error) return null
  return (
    <div style={{ padding: 'var(--space-2) var(--space-4)' }}>
      <ErrorBanner message={error} onDismiss={clearError} />
    </div>
  )
}

function Lines({ chat }: { chat: GuidedPractice }) {
  const { card } = chat.screen
  const outcomeOf = (messageId: number) =>
    chat.outcomes[messageId] === 'met' ? (
      <GotItAcross isNew={messageId === chat.justMetId} />
    ) : undefined
  return (
    <ChatTranscript
      conversationId={chat.conversationId}
      transcript={chat.transcript}
      progress={{ isStreaming: chat.isConnecting, status: 'idle' }}
      audio={chat.audio}
      markUnder={outcomeOf}
      below={card ? sizeOf(card) : undefined}
    />
  )
}

interface AnswerAreaProps {
  chat: GuidedPractice
  languages: CardLanguages
}

/** The goal, and what the learner answers it with. There are no suggestions (012 FR-039). */
function AnswerArea({ chat, languages }: AnswerAreaProps) {
  const [isHelperOpen, setIsHelperOpen] = useState(false)
  const { card } = chat.screen
  return (
    <>
      {isHelperOpen && <Helper chat={chat} onClose={() => setIsHelperOpen(false)} />}
      {card && <Card chat={chat} card={card} languages={languages} />}
      <footer>
        <GuidedComposer
          chat={chat}
          isHelperOpen={isHelperOpen}
          onToggleHelper={() => setIsHelperOpen((isOpen) => !isOpen)}
        />
      </footer>
    </>
  )
}

interface CardProps extends AnswerAreaProps {
  card: GuidedCard
}

const Card = ({ chat, card, languages }: CardProps) => (
  <GoalCard
    card={card}
    languages={languages}
    onRetry={chat.retry}
    onOpenHint={chat.openHint}
    onListen={chat.listenToPhrase}
  />
)

/** Changes whenever the card may grow over the newest line. */
function sizeOf(card: GuidedCard): string {
  if (card.kind !== 'goal') return cardText(card)
  return [cardText(card), card.goal.hints_opened, card.hint?.message].join()
}

function Helper({ chat, onClose }: { chat: GuidedPractice; onClose: () => void }) {
  return (
    <ExpressionHelperPanel
      conversationId={chat.conversationId}
      targetName={chat.language.targetName}
      nativeName={chat.language.nativeName}
      onClose={onClose}
    />
  )
}

interface GuidedComposerProps {
  chat: GuidedPractice
  isHelperOpen: boolean
  onToggleHelper: () => void
}

function GuidedComposer({ chat, ...helper }: GuidedComposerProps) {
  const { isBoxOn, canSend } = chat.screen
  return (
    <Composer
      box={chat.box}
      isOff={!isBoxOn}
      isMicrophoneOff={!isBoxOn}
      isSendOff={!canSend}
      isAwaitingRetry={false}
      {...helper}
    />
  )
}
