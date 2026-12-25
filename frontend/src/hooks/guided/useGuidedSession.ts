import { useEffect, useRef } from 'react'
import type { GuidedMoment } from '../../services/guidedScreen'
import type { ReplyAudio } from '../chat/useReplyAudio'
import { useTranscript } from '../chat/useTranscript'
import type { GuidedSession, SentAttempt } from './guidedSession'
import { openPage } from './guidedSteps'
import { useGuidedMoment } from './useGuidedMoment'
import { usePresence } from './usePresence'

interface OpenedSession {
  session: GuidedSession
  moment: GuidedMoment
  isEnded: boolean
  end: () => void
}

/** The one conversation of this screen, opened once. */
export function useGuidedSession(
  conversationId: number,
  audio: ReplyAudio,
  showError: (message: string) => void
): OpenedSession {
  const transcript = useTranscript()
  const { moment, now, change } = useGuidedMoment()
  const { isEnded, isOpen, end } = usePresence()
  const session = {
    ...{ conversationId, audio, showError, transcript, now, change, isOpen },
    ...useThingsToKeep(),
  }
  useOnce(() => void openPage(session))
  return { session, moment, isEnded, end }
}

const useThingsToKeep = () => ({
  lastShownId: useRef(0),
  unsettled: useRef<SentAttempt | null>(null),
  notTakenBack: useRef<string | null>(null),
  dropOutdatedText: useRef(() => {}),
})

/** Strict mode runs effects twice. */
function useOnce(act: () => void): void {
  const hasStarted = useRef(false)
  useEffect(() => {
    if (hasStarted.current) return
    hasStarted.current = true
    act()
    // Once: another conversation gets a screen of its own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
