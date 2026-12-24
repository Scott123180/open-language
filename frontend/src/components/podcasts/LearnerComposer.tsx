import { useState } from 'react'
import type { CSSProperties } from 'react'
import { useMessageBox } from '../../hooks/chat/useMessageBox'
import type { PodcastEpisode } from '../../hooks/podcasts/usePodcastEpisode'
import { useAnnouncement } from '../../hooks/useAnnouncement'
import type { Episode } from '../../services/podcastsApi'
import { getEpisodeSuggestions } from '../../services/podcastsApi'
import Composer from '../chat/Composer'
import ExpressionHelperPanel from '../chat/ExpressionHelperPanel'
import SuggestedResponsePanel from '../chat/SuggestedResponsePanel'
import ErrorBanner from '../shared/ErrorBanner'
import LiveRegion from '../shared/LiveRegion'

type Send = PodcastEpisode['send']

interface LearnerComposerProps {
  episode: Episode
  isPending: boolean
  isAwaitingRetry: boolean
  lastMessageId: number | undefined
  onSend: Send
}

const footerStyle: CSSProperties = {
  borderTop: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
}

/** At the learner's turn: suggestions, the expression helper and the message box (FR-027). */
export default function LearnerComposer(props: LearnerComposerProps) {
  const { episode, isPending, isAwaitingRetry } = props
  const helper = useHelperToggle()
  const { box, error, clearError, announcement } = useEpisodeBox(episode.language, props.onSend)
  return (
    <footer style={footerStyle}>
      <Suggestions {...props} />
      {helper.isHelperOpen && <Helper episode={episode} onClose={helper.onToggleHelper} />}
      {error && <ErrorBanner message={error} onDismiss={clearError} />}
      <Composer box={box} isOff={isPending} isAwaitingRetry={isAwaitingRetry} {...helper} />
      <LiveRegion announcement={announcement} />
    </footer>
  )
}

function useHelperToggle() {
  const [isHelperOpen, setIsHelperOpen] = useState(false)
  return { isHelperOpen, onToggleHelper: () => setIsHelperOpen((isOpen) => !isOpen) }
}

/** The message box, with what went wrong before its words were sent. */
function useEpisodeBox(languageCode: string, onSend: Send) {
  const [error, setError] = useState<string | null>(null)
  const { announcement, announce } = useAnnouncement()
  const clearError = () => setError(null)
  const box = useMessageBox({
    languageCode,
    send: ({ content, inputSource, transcriptionConfidence: confidence, isReviewed }, outcome) =>
      onSend(content, inputSource, { confidence, isReviewed, outcome }),
    showError: setError,
    clearError,
    announce,
  })
  return { box, error, clearError, announcement }
}

function Suggestions({ episode, isPending, lastMessageId }: LearnerComposerProps) {
  return (
    <SuggestedResponsePanel
      conversationId={episode.conversation_id}
      isDisabled={isPending}
      lastMessageId={lastMessageId}
      fetchSuggestions={getEpisodeSuggestions}
    />
  )
}

function Helper({ episode, onClose }: { episode: Episode; onClose: () => void }) {
  return (
    <ExpressionHelperPanel
      conversationId={episode.conversation_id}
      targetName={episode.language_name}
      nativeName={episode.native_language_name}
      onClose={onClose}
    />
  )
}
