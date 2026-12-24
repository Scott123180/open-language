import type { Ref } from 'react'
import { useEpisodeBox } from '../../hooks/podcasts/useEpisodeBox'
import type { EpisodeBox } from '../../hooks/podcasts/useEpisodeBox'
import type { PodcastEpisode } from '../../hooks/podcasts/usePodcastEpisode'
import ComposerStrip from '../chat/ComposerStrip'
import ErrorBanner from '../shared/ErrorBanner'
import LiveRegion from '../shared/LiveRegion'
import EpisodeControls from './EpisodeControls'
import LearnerComposer from './LearnerComposer'

interface EpisodeFooterProps {
  state: PodcastEpisode
  continueRef: Ref<HTMLButtonElement>
}

const WAITING = 'Your words are in the message box. You can send them on your next turn.'

/** Pass and End episode drop what waits in the message box, and nothing of it is sent (012 FR-011). */
const dropping = (discard: () => void, act: () => void) => () => {
  discard()
  act()
}

interface ControlsRowProps extends EpisodeFooterProps {
  onDiscard: () => void
}

function ControlsRow({ state, continueRef, onDiscard }: ControlsRowProps) {
  return (
    <div style={{ padding: 'var(--space-2) var(--space-4)' }}>
      <EpisodeControls
        turn={state.turn}
        awaiting={state.awaiting}
        isPending={state.isPending}
        canJumpIn={state.canJumpIn && !state.isJumpingIn}
        canPass={state.canPass}
        onContinue={state.next}
        onEnd={dropping(onDiscard, state.end)}
        onJumpIn={state.jumpIn}
        onPass={dropping(onDiscard, state.pass)}
        continueRef={continueRef}
      />
    </div>
  )
}

/** The input bar, or a note about the words that wait until it opens again. */
function AnswerArea({ state, words }: { state: PodcastEpisode; words: EpisodeBox }) {
  if (words.isWaiting) return <ComposerStrip text={WAITING} />
  if (!words.isInputShown || !state.episode) return null
  return (
    <LearnerComposer
      episode={state.episode}
      box={words.box}
      isOff={state.isPending || !words.canAnswer}
      isAwaitingRetry={state.isAwaitingRetry}
      lastMessageId={state.lines[state.lines.length - 1]?.message_id}
    />
  )
}

/** The actions of the moment: Continue at the hosts' turn, the input bar at the learner's, and
 * after a Jump in (plan interpretation 9). */
export default function EpisodeFooter({ state, continueRef }: EpisodeFooterProps) {
  const words = useEpisodeBox(state)
  return (
    <>
      <ControlsRow state={state} continueRef={continueRef} onDiscard={words.box.discard} />
      {words.error && <ErrorBanner message={words.error} onDismiss={words.clearError} />}
      <AnswerArea state={state} words={words} />
      <LiveRegion announcement={words.announcement} />
    </>
  )
}
