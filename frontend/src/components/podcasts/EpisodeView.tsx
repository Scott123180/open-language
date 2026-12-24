import AudioPlayer from '../shared/AudioPlayer'
import type { PodcastEpisode } from '../../hooks/podcasts/usePodcastEpisode'
import type { Episode } from '../../services/podcastsApi'
import { useEpisodeAudio } from '../../hooks/podcasts/useEpisodeAudio'
import type { StreamedSpeech } from '../../hooks/podcasts/useEpisodeAudio'
import { useContinueFocus } from '../../hooks/podcasts/useContinueFocus'
import { useShowText } from '../../hooks/podcasts/useShowText'
import ShowTextSwitch from './ShowTextSwitch'
import SummaryBar from '../chat/SummaryBar'
import EpisodeHeader from './EpisodeHeader'
import HostVoiceNotices from './HostVoiceNotices'
import TurnBanner from './TurnBanner'
import EpisodeTranscript from './EpisodeTranscript'
import EpisodeError from './EpisodeError'
import EpisodeFooter from './EpisodeFooter'
import { lastSpeakerName } from './speakerName'
import PlainNotice from './PlainNotice'

const streamedSpeech = (state: PodcastEpisode): StreamedSpeech => ({
  streamParts: state.streamParts,
  streamedIds: state.streamedIds,
  lostStreamId: state.lostStreamId,
})

const layoutStyle = { display: 'flex', flexDirection: 'column' as const, height: '100vh', background: 'var(--color-bg)' }

/** A loaded episode: header, notices, whose turn it is, the lines, and the actions. */
export default function EpisodeView({ state, episode }: { state: PodcastEpisode; episode: Episode }) {
  const audio = useEpisodeAudio(state.lines, episode.hosts, streamedSpeech(state))
  const continueRef = useContinueFocus(state.lines.length, state.awaiting)
  const showText = useShowText(state.isListening, audio.canSpeak)
  return (
    <main style={layoutStyle}>
      <EpisodeHeader episode={episode} />
      <SummaryBar conversationId={episode.conversation_id} lastMessageId={state.lines[state.lines.length - 1]?.message_id}>
        {state.isListening && <ShowTextSwitch isOn={showText.isOn} onChange={showText.change} />}
      </SummaryBar>
      <HostVoiceNotices hosts={episode.hosts} />
      <PlainNotice message={episode.shared_voice_notice} />
      <TurnBanner turn={state.turn} speakerName={lastSpeakerName(state.lines, episode.hosts)} />
      <EpisodeTranscript conversationId={episode.conversation_id} lines={state.lines} hosts={episode.hosts} notes={state.notes} audio={audio} isHidden={showText.isHidden} onReveal={state.reveal} arriving={state.arriving} isArrivingHidden={state.isListening && !showText.isOn} />
      <EpisodeError message={state.error} onRetry={state.canRetry ? state.retry : undefined} />
      <EpisodeFooter state={state} continueRef={continueRef} />
      <AudioPlayer src={audio.source?.src ?? null} autoPlay playbackRate={audio.source?.rate ?? 1} onEnded={audio.stopped} />
    </main>
  )
}
