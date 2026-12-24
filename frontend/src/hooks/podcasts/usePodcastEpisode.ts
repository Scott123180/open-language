import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react'
import type { Dispatch, MutableRefObject } from 'react'
import * as podcasts from '../../services/podcastsApi'
import type { EpisodeStreamHandlers } from '../../services/podcastsApi'
import type { SendOutcome } from '../chat/sendOutcome'
import { episodeReducer, initialEpisodeState } from './episodeState'
import type { EpisodeAction, EpisodeState } from './episodeState'

type StartStream = (handlers: EpisodeStreamHandlers) => Promise<void>
type RunStream = (start: StartStream, spoken?: SpokenLine) => void

/** The learner's line that a stream sends, and who wants to know what became of it. */
interface SpokenLine {
  text: string
  outcome?: SendOutcome
}

/** What comes with the learner's words. Typed words need none of it. */
export interface SendDetails {
  confidence?: number
  /** The learner has seen the heard words in the box (012 FR-008). */
  isReviewed?: boolean
  outcome?: SendOutcome
}

export interface EpisodeActions {
  next: () => void
  retry: () => void
  /** `onAccepted` is not called when the request fails: the learner's turn is as it was. */
  end: (onAccepted?: () => void) => void
  send: (text: string, source: 'voice' | 'keyboard', details?: SendDetails) => void
  reveal: (messageId: number) => void
  jumpIn: () => void
  pass: (onAccepted?: () => void) => void
}

export type PodcastEpisode = EpisodeState & EpisodeActions & { isListening: boolean }

const LISTEN_FORMAT = 'listen'

/**
 * One episode's turn state machine. The server decides whose turn it is; this hook only relays
 * its frames, asks for the opening and for the reply to the learner by itself, and waits for
 * Continue otherwise (FR-016). One action runs at a time.
 */
export function usePodcastEpisode(conversationId: number): PodcastEpisode {
  const [state, dispatch] = useReducer(episodeReducer, initialEpisodeState)
  const pendingRef = useRef(false)
  const run = useStreamRunner(dispatch, pendingRef)
  useLoadedEpisode(conversationId, dispatch)
  const actions = useEpisodeActions(conversationId, run, dispatch)
  useAutoNext(state, actions.next)
  return { ...state, ...actions, isListening: state.episode?.format === LISTEN_FORMAT }
}

const NOBODY_ASKED: SendOutcome = { onSaved: () => {}, onRefused: () => {} }

function streamHandlers(dispatch: Dispatch<EpisodeAction>, spoken?: SpokenLine): EpisodeStreamHandlers {
  return {
    onLine: (frame) => dispatch({ type: 'line', frame }),
    onDone: (frame) => dispatch({ type: 'done', frame }),
    onError: (message) => dispatch({ type: 'error', message }),
    onFeedback: (frame) => dispatch({ type: 'feedback', frame }),
    onLineStarted: (event) => dispatch({ type: 'lineStarted', event }),
    onLinePart: (event) => dispatch({ type: 'linePart', event }),
    onLineLost: (streamId) => dispatch({ type: 'lineLost', streamId }),
    ...(spoken && messageHandlers(dispatch, spoken)),
  }
}

/** The turn has changed on the server once a line, or the end of the answer, arrives. */
function accepting(handlers: EpisodeStreamHandlers, onAccepted: () => void = () => {}): EpisodeStreamHandlers {
  return {
    ...handlers,
    onLine: (frame) => {
      onAccepted()
      handlers.onLine(frame)
    },
    onDone: (frame) => {
      onAccepted()
      handlers.onDone(frame)
    },
  }
}

/** An error before the message is saved is the message's own, not a host line's. */
function messageHandlers(dispatch: Dispatch<EpisodeAction>, { text, outcome = NOBODY_ASKED }: SpokenLine) {
  let isSaved = false
  return {
    onUserSaved: (messageId: number) => {
      isSaved = true
      dispatch({ type: 'learner', messageId, content: text })
      outcome.onSaved()
    },
    onError: (message: string) => {
      dispatch({ type: isSaved ? 'error' : 'unsent', message })
      if (!isSaved) outcome.onRefused()
    },
  }
}

function useStreamRunner(
  dispatch: Dispatch<EpisodeAction>,
  pendingRef: MutableRefObject<boolean>,
): RunStream {
  return useCallback(
    (start, spoken) => {
      if (pendingRef.current) return spoken?.outcome?.onRefused()
      pendingRef.current = true
      dispatch({ type: spoken ? 'sending' : 'pending' })
      void start(streamHandlers(dispatch, spoken)).finally(() => {
        pendingRef.current = false
        dispatch({ type: 'settled' })
      })
    },
    [dispatch, pendingRef],
  )
}

function useLoadedEpisode(conversationId: number, dispatch: Dispatch<EpisodeAction>): void {
  useEffect(() => {
    let isCurrent = true
    podcasts
      .getEpisode(conversationId)
      .then((episode) => {
        if (!isCurrent) return
        dispatch({ type: 'loaded', episode })
        if (episode.status !== 'completed') void podcasts.warmEpisodeSession(conversationId)
      })
      .catch((e: Error) => isCurrent && dispatch({ type: 'error', message: e.message }))
    return () => {
      isCurrent = false
    }
  }, [conversationId, dispatch])
}

function useEpisodeActions(
  conversationId: number,
  run: RunStream,
  dispatch: Dispatch<EpisodeAction>,
): EpisodeActions {
  return useMemo(() => {
    const next = () => run((handlers) => podcasts.streamEpisodeNext(conversationId, handlers))
    return {
      next,
      retry: next,
      end: (onAccepted) => run((handlers) => podcasts.streamEpisodeEnd(conversationId, accepting(handlers, onAccepted))),
      pass: (onAccepted) => run((handlers) => podcasts.streamEpisodePass(conversationId, accepting(handlers, onAccepted))),
      send: (text, source, { confidence, isReviewed, outcome } = {}) => {
        const body = { content: text, input_source: source, transcription_confidence: confidence, is_reviewed: isReviewed }
        run((handlers) => podcasts.streamEpisodeMessage(conversationId, body, handlers), { text, outcome })
      },
      ...localActions(conversationId, dispatch),
    }
  }, [conversationId, run, dispatch])
}

/** Actions that change the screen at once, without waiting for a line. */
function localActions(conversationId: number, dispatch: Dispatch<EpisodeAction>) {
  return {
    reveal: (messageId: number) => revealLine(conversationId, messageId, dispatch),
    jumpIn: () => dispatch({ type: 'jumpedIn' }),
  }
}

/** Shown at once; stored in the background. A failed save only costs the reveal on reload. */
function revealLine(conversationId: number, messageId: number, dispatch: Dispatch<EpisodeAction>) {
  dispatch({ type: 'revealed', messageId })
  void podcasts.revealLine(conversationId, messageId).catch(() => undefined)
}

/** The opening, and the reply to the learner, are asked for without a press (FR-016). */
function useAutoNext(state: EpisodeState, next: () => void): void {
  const isAutomatic = state.awaiting === 'opening' || state.awaiting === 'reply'
  const shouldAsk =
    state.episode !== null && state.turn === 'hosts' && isAutomatic && !state.isPending && !state.error
  useEffect(() => {
    if (shouldAsk) next()
  }, [shouldAsk, next])
}
