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
}

export interface Redo {
  isOpen: boolean
  isSending: boolean
  open: () => void
  cancel: () => void
  close: () => void
  /** Null unless it is unknown whether the new version was saved. */
  checkAgain: (() => void) | null
  /** The redo was cancelled, and its button has not had focus since. */
  isButtonFocusWanted: boolean
  markButtonFocused: () => void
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
  const { opened, start, close } = state
  const { wantButtonFocus, ...buttonFocus } = useButtonFocus()
  const sendNewVersion = newVersionSender(screen, state)
  const box = useMessageBox({ ...screen, send: opened ? sendNewVersion : screen.send })
  const cancel = () => {
    box.put(opened?.setAside ?? box.contents)
    screen.clearError()
    wantButtonFocus()
    close()
  }
  const redo = {
    ...buttonFocus,
    ...{ isOpen: opened !== null, isSending: opened?.isSending ?? false, cancel, close },
    open: () => openWith(screen, box, start),
    checkAgain: checkAgainFor(state, screen, box),
  }
  return { box, redo }
}

function useButtonFocus() {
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
function openWith(
  { latest, announce }: RedoScreen,
  box: MessageBoxControl,
  start: (setAside: MessageBox) => void
): void {
  if (!latest) return
  start(box.contents)
  box.put(withReturnedText(EMPTY_BOX, latest.content))
  box.requestFocus()
  announce(REDOING)
}

function newVersionSender({ latest, replace }: RedoScreen, { change, close }: OpenRedoState) {
  return (turn: LearnerTurn, outcome: SendOutcome): void => {
    if (!latest) return outcome.onRefused()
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
