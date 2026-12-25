import type { ReplyAudio } from '../../hooks/chat/useReplyAudio'
import AudioPlayer from '../shared/AudioPlayer'

/** Reads the chosen partner line aloud. */
export default function ReplyPlayer({ audio }: { audio: ReplyAudio }) {
  return (
    <AudioPlayer src={audio.source} autoPlay playbackRate={audio.rate} onEnded={audio.markEnded} />
  )
}
