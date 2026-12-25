import { useState } from 'react'
import {
  useConversationLanguage,
  type ConversationLanguage,
} from '../../components/chat/useConversationLanguage'
import type { Conversation } from '../../services/api'
import { canRedo } from '../../services/redo'
import { useAnnouncement, type Announcer } from '../useAnnouncement'
import type { MessageBoxControl } from './useMessageBox'
import { useRedo, type Redo, type RedoScreen } from './useRedo'
import { useReplyAudio, type ReplyAudio } from './useReplyAudio'
import { useRoleplayTurns, type RoleplayTurns } from './useRoleplayTurns'
import { latestLearnerLine, useTranscript, type Transcript } from './useTranscript'

export interface Roleplay {
  conversationId: number
  language: ConversationLanguage
  audio: ReplyAudio
  transcript: Transcript
  turns: RoleplayTurns
  announcer: Announcer
  box: MessageBoxControl
  redo: Redo
  isRedoOffered: boolean
  /** Ends the opening line, any speech and a redo, at once. */
  stop: () => void
}

/** Everything a role-play screen shows and does. */
export function useRoleplay(conversationId: number, conversation: Conversation | null): Roleplay {
  const [isEnding, setIsEnding] = useState(false)
  const language = useConversationLanguage(conversation)
  const audio = useReplyAudio(language.isVoiceInstalled)
  const transcript = useTranscript()
  const turns = useRoleplayTurns(conversationId, transcript, audio)
  const announcer = useAnnouncement()
  const speech = { announce: announcer.announce, beforeRecording: audio.stop }
  const { box, redo } = useRoleplayBox(language.targetCode, transcript, turns, speech)
  // Until the conversation is loaded, it is not known whether it has ended.
  const hasEnded = isEnding || conversation?.status !== 'active'
  const isRedoOffered = !redo.isOpen && canRedoNow(transcript, turns, box, hasEnded)
  const stop = () => {
    setIsEnding(true)
    turns.stop()
    redo.close()
    box.discard()
  }
  const chat = { conversationId, language, audio, transcript, turns, announcer }
  return { ...chat, box, redo, isRedoOffered, stop }
}

function useRoleplayBox(
  languageCode: string,
  transcript: Transcript,
  turns: RoleplayTurns,
  speech: Pick<RedoScreen, 'announce' | 'beforeRecording'>
) {
  return useRedo({
    ...{ languageCode, ...speech },
    latest: latestLearnerLine(transcript.entries),
    ...{ send: turns.send, replace: turns.replace },
    ...{ findOut: turns.findOut, findOutQuietly: turns.findOutQuietly },
    showError: turns.progress.showError,
    clearError: turns.progress.clearError,
  })
}

function canRedoNow(
  transcript: Transcript,
  { progress }: RoleplayTurns,
  { isRecording, isTranscribing }: MessageBoxControl,
  hasEnded: boolean
): boolean {
  return canRedo({
    hasLearnerMessage: latestLearnerLine(transcript.entries) !== null,
    isReplyArriving: progress.isStreaming,
    ...{ isRecording, isTranscribing, isAttemptOpen: false, hasEnded },
  })
}
