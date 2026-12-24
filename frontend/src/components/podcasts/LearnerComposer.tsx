import { useState } from 'react'
import type { CSSProperties } from 'react'
import type { MessageBoxControl } from '../../hooks/chat/useMessageBox'
import type { Episode } from '../../services/podcastsApi'
import { getEpisodeSuggestions } from '../../services/podcastsApi'
import Composer from '../chat/Composer'
import ExpressionHelperPanel from '../chat/ExpressionHelperPanel'
import SuggestedResponsePanel from '../chat/SuggestedResponsePanel'

interface LearnerComposerProps {
  episode: Episode
  box: MessageBoxControl
  /** True while nothing can be sent: a line is on its way, or the hosts have the floor. */
  isOff: boolean
  isAwaitingRetry: boolean
  lastMessageId: number | undefined
}

const footerStyle: CSSProperties = {
  borderTop: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
}

/** At the learner's turn: suggestions, the expression helper and the message box (FR-027). */
export default function LearnerComposer(props: LearnerComposerProps) {
  const { episode, box, isOff, isAwaitingRetry } = props
  const helper = useHelperToggle()
  return (
    <footer style={footerStyle}>
      <Suggestions {...props} />
      {helper.isHelperOpen && <Helper episode={episode} onClose={helper.onToggleHelper} />}
      <Composer box={box} isOff={isOff} isAwaitingRetry={isAwaitingRetry} {...helper} />
    </footer>
  )
}

function useHelperToggle() {
  const [isHelperOpen, setIsHelperOpen] = useState(false)
  return { isHelperOpen, onToggleHelper: () => setIsHelperOpen((isOpen) => !isOpen) }
}

function Suggestions({ episode, isOff, lastMessageId }: LearnerComposerProps) {
  return (
    <SuggestedResponsePanel
      conversationId={episode.conversation_id}
      isDisabled={isOff}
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
