import { useState } from 'react'
import type { Ref } from 'react'
import type { PodcastEpisode } from '../../hooks/podcasts/usePodcastEpisode'
import EpisodeControls from './EpisodeControls'
import LearnerComposer from './LearnerComposer'

interface EpisodeFooterProps {
  state: PodcastEpisode
  continueRef: Ref<HTMLButtonElement>
}

/** Pass and End episode drop what waits in the message box, and nothing of it is sent (012 FR-011). */
function useActionsThatDropWords(state: PodcastEpisode) {
  const [dropCount, setDropCount] = useState(0)
  const dropping = (act: () => void) => () => {
    setDropCount((count) => count + 1)
    act()
  }
  return { dropCount, pass: dropping(state.pass), end: dropping(state.end) }
}

interface ControlsRowProps extends EpisodeFooterProps {
  onPass: () => void
  onEnd: () => void
}

function ControlsRow({ state, continueRef, onPass, onEnd }: ControlsRowProps) {
  return (
    <div style={{ padding: 'var(--space-2) var(--space-4)' }}>
      <EpisodeControls
        turn={state.turn}
        awaiting={state.awaiting}
        isPending={state.isPending}
        canJumpIn={state.canJumpIn && !state.isJumpingIn}
        canPass={state.canPass}
        onContinue={state.next}
        onEnd={onEnd}
        onJumpIn={state.jumpIn}
        onPass={onPass}
        continueRef={continueRef}
      />
    </div>
  )
}

/** The actions of the moment: Continue at the hosts' turn, the input bar at the learner's, and
 * after a Jump in (plan interpretation 9). */
export default function EpisodeFooter({ state, continueRef }: EpisodeFooterProps) {
  const { dropCount, pass, end } = useActionsThatDropWords(state)
  const isComposing = state.turn === 'learner' || state.isJumpingIn
  return (
    <>
      <ControlsRow state={state} continueRef={continueRef} onPass={pass} onEnd={end} />
      {isComposing && state.episode && (
        <LearnerComposer key={dropCount} episode={state.episode} isPending={state.isPending} isAwaitingRetry={state.isAwaitingRetry} lastMessageId={state.lines[state.lines.length - 1]?.message_id} onSend={state.send} />
      )}
    </>
  )
}
