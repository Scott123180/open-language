import { useState } from 'react'
import type { LearnerTurn } from '../../services/api'
import { EMPTY_BOX, withReturnedText, type MessageBox } from '../../services/messageBox'
import type { SendOutcome } from './sendOutcome'
import { useMessageBox, type MessageBoxControl, type MessageBoxScreen } from './useMessageBox'

export const REDOING = 'Redoing your last message'

export interface LearnerLine {
  id: number
  content: string
}

/** What became of a new version. */
export interface RedoOutcome extends SendOutcome {
  /** After `onRefused`: the connection was lost, and it is not known whether it was saved. */
  onUnknown: () => void
}

/** The screen around a message box whose last message can be said again. */
export interface RedoScreen extends MessageBoxScreen {
  /** The learner's latest message. While a redo is open, it is the one that is replaced. */
  latest: LearnerLine | null
  replace: (turn: LearnerTurn, replacedId: number, outcome: RedoOutcome) => void
  /** Finds out whether a new version was saved after all. */
  findOut: (replacedId: number, outcome: RedoOutcome) => void
  /** The same after a Cancel. Only a version that was saved is reported. */
  findOutQuietly: (replacedId: number, onSaved: () => void) => void
}

/** What a transcript needs, to offer Redo and to show that it is open. */
export interface RedoOffer {
  isOpen: boolean
  open: () => void
  /** The redo was cancelled, and its button has not had focus since. */
  isButtonFocusWanted: boolean
  markButtonFocused: () => void
}

export interface Redo extends RedoOffer {
  isSending: boolean
  cancel: () => void
  close: () => void
  /** Null unless it is unknown whether the new version was saved. */
  checkAgain: (() => void) | null
}

interface OpenRedo {
  /** The unsent text that Cancel brings back (012 FR-017). */
  setAside: MessageBox
  isSending: boolean
  /** The new version of which it is not known whether it was saved. */
  unknownText: string | null
}

/** The message box, and the redo that borrows it (012 ui-state §3). */
export function useRedo(screen: RedoScreen): { box: MessageBoxControl; redo: Redo } {
  const state = useOpenRedo()
  const { opened, close } = state
  const { wantButtonFocus, ...buttonFocus } = useButtonFocus()
  const send = opened ? newVersionSender(screen, state) : screen.send
  const box = useMessageBox({ ...screen, send })
  const cancel = () => {
    box.put(opened?.setAside ?? box.contents)
    wantButtonFocus()
    close()
    settleCancelled(opened, screen, box)
  }
  const redo = {
    ...{ isOpen: opened !== null, isSending: opened?.isSending ?? false },
    ...{ ...buttonFocus, cancel, close },
    open: () => openWith(screen, box, state.start),
    checkAgain: checkAgainFor(state, screen, box),
  }
  return { box, redo }
}

/** An error about the new version is out of date. If the version may have been saved, and was, the
 * text set aside goes too, because the line it answered is gone (012 FR-017). */
function settleCancelled(
  opened: OpenRedo | null,
  { latest, findOutQuietly, clearError }: RedoScreen,
  box: MessageBoxControl
): void {
  clearError()
  if (!latest || !opened?.unknownText) return
  findOutQuietly(latest.id, () => box.takeOut(opened.setAside.text.trim()))
}

export function useButtonFocus() {
  const [isButtonFocusWanted, setIsButtonFocusWanted] = useState(false)
  return {
    isButtonFocusWanted,
    wantButtonFocus: () => setIsButtonFocusWanted(true),
    markButtonFocused: () => setIsButtonFocusWanted(false),
  }
}

type OpenRedoState = ReturnType<typeof useOpenRedo>

function useOpenRedo() {
  const [opened, setOpened] = useState<OpenRedo | null>(null)
  return {
    opened,
    change: (part: Partial<OpenRedo>) => setOpened((now) => now && { ...now, ...part }),
    start: (setAside: MessageBox) => setOpened({ setAside, isSending: false, unknownText: null }),
    close: () => setOpened(null),
  }
}

/** The whole message counts as app text, so a new recording replaces all of it (012 FR-018). */
export function openWith(
  { latest, announce }: Pick<RedoScreen, 'latest' | 'announce'>,
  box: MessageBoxControl,
  start: (setAside: MessageBox) => void
): void {
  if (!latest) return
  start(box.contents)
  box.put(withReturnedText(EMPTY_BOX, latest.content))
  box.requestFocus()
  announce(REDOING)
}

function newVersionSender({ latest, replace }: RedoScreen, state: OpenRedoState) {
  const { opened, change, close } = state
  return (turn: LearnerTurn, outcome: SendOutcome): void => {
    // Words that were heard while the first request still runs wait in the box.
    if (!latest || opened?.isSending) return outcome.onRefused()
    change({ isSending: true, unknownText: null })
    replace(turn, latest.id, {
      onSaved: () => {
        outcome.onSaved()
        close()
      },
      onRefused: () => {
        change({ isSending: false })
        outcome.onRefused()
      },
      onUnknown: () => change({ unknownText: turn.content }),
    })
  }
}

function checkAgainFor(
  { opened, change, close }: OpenRedoState,
  { latest, findOut }: RedoScreen,
  box: MessageBoxControl
): (() => void) | null {
  const unknownText = opened?.unknownText
  if (!latest || !unknownText) return null
  return () => {
    change({ isSending: true })
    findOut(latest.id, {
      onSaved: () => {
        box.takeOut(unknownText)
        close()
      },
      onRefused: () => change({ isSending: false, unknownText: null }),
      onUnknown: () => change({ unknownText }),
    })
  }
}
