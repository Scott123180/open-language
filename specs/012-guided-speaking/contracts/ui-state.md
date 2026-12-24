# Contract: UI State

**Feature**: `012-guided-speaking` | **API**: [api.md](api.md) | **Reference**: [../wireframe/index.html](../wireframe/index.html)

## 1. Message box (`frontend/src/services/messageBox.ts`, pure)

Shared by role-play, guided practice and podcasts.

```ts
interface MessageBox {
  text: string
  join: number | null            // null: only typed text
  heard: { confidence: number | null; isLow: boolean } | null
}
edited(box, newText): MessageBox          // FR-005, rules 1 to 4
withHeardText(box, transcription): MessageBox  // FR-004
withReturnedText(box, text): MessageBox   // Redo and Try again (FR-059)
withoutAppText(box): MessageBox           // review off (FR-010)
```

`edited` strips the longest shared ending, then the longest shared beginning, and applies the rules in
order. An edit that clears the box, or removes the join, also clears `heard`. The algorithm was run
against all eight FR-005 examples, typed letter by letter and pasted, and every result matched
(research R1). Those examples are its first unit tests.

| Event | Review on | Review off |
|---|---|---|
| Recording stops, words heard | `withHeardText`, focus the box, announce "Your words are in the message box." | `withoutAppText`, then send the heard words alone |
| Recording stops, nothing heard or an error | Today's message. The box does not change | The same |
| Send or Enter | Sends the whole box, `is_reviewed: true` if `heard` | Same |
| Role-play and podcasts: `user_message_saved` | The box empties | After Send, the box empties. After a recording, it stays as `withoutAppText` left it, so typed "Hola," stays |
| Role-play and podcasts: refused, or connection lost | The box keeps its text (FR-025) | After Send, the same. After a recording, `withHeardText` puts the heard words in the box, so nothing is lost |
| Podcasts: words heard at the hosts' turn | They wait in the box. While the input bar is closed, a strip in its place says "Your words are in the message box. You can send them on your next turn." | The same; nothing is sent by itself |
| Podcasts: Pass or End episode | Speech stops at once. The text is dropped when the request succeeds, and stays if it fails | The same |
| Guided practice: an attempt is sent | The box empties at once, and the text moves to the dashed attempt | After Send, the same. After a recording, only the heard words move, and the box stays as `withoutAppText` left it |
| Guided practice: the attempt is refused, or never arrived (data-model §6) | The box is again as it was at the send, and the dashed attempt goes | After Send, the same. After a recording, `withHeardText` puts the heard words in the box |
| Guided practice: a late answer for an attempt that was cancelled or replaced | The box does not change | The same |
| Guided practice: a failed read put the text back, and a later read finds the attempt | The sent text leaves the box again, unless the learner has changed it since (data-model §6) | The same |

The low-confidence note shows while `heard?.isLow` is true. `input_source` is `voice` when `heard` is set,
and otherwise `keyboard`.

## 2. Transcript

Each entry has a stable `key`, set when it is added, never its index. The learning tools and word lookup
keep results inside the bubble, so an index key would show the old message's results on the new one.

An entry is `sent`, `streaming` or `leaving`. When a redo is saved, the withdrawn entries become
`leaving` (folding, `aria-hidden`), and go when the fold ends, or at once with reduced motion.

## 3. Redo

| State | Shown |
|---|---|
| Offered | "Redo" under the latest learner message |
| Open | Old exchange at 45% opacity, text in the box, focus in the box, strip "Redoing your last message" with Cancel |
| Sending | Same strip, no Cancel in role-play. In guided practice Cancel stays until the attempt joins, also while it is checked |

`canRedo` is one pure function. It is false while any of these holds: a reply arrives, recording,
transcribing, an attempt is being checked or awaits a decision, the chat has ended, or no learner message
exists. Podcasts never call it.

Opening a redo saves the box, and nothing else. Then it calls `withReturnedText` on an empty box, so the whole text
counts as app text and a new recording replaces all of it (FR-018). Cancel puts the box back and closes the redo. In guided
practice it also deletes the attempt, if one was sent, and Send stays off until that is
answered (data-model §5.1). What the screen then shows is worked out from the latest server state and the requests still running, never from a copy of the old screen. So a goal that
arrived, or failed, while the redo was open shows correctly. If the attempt joined just before Cancel, the
client finds a newer `latest_learner_message_id`, shows the new version and does not restore the old one.

`canRedo` stays true while a goal, hint or swap is being made.

On success, in this order: stop audio (`src` null), remove the withdrawn notes and entries, clear the open
Summary and ask for it again after the new reply ends. The Summary gets a `revision` number that only a
redo raises, so ordinary role-play still never refreshes an open Summary.

If the server refuses the redo, its `detail` is shown (api §3). If that says that the message is no longer the
latest, the client also reloads the transcript.

If the connection is lost before `user_message_saved`, the client loads the transcript:

| The transcript has | The client |
|---|---|
| No replaced message any more | It was saved. Closes the redo and shows the new version, with Redo. Without a reply, it also says "The connection was lost." |
| The replaced message still | Shows what is saved, keeps the redo and the text, and says "Your new version was not sent. It is still in the message box." |
| No answer | Keeps the redo and the text, says "The connection was lost. Your words are still in the message box." and offers Retry, which loads the transcript again. Cancel loads it too |

An ordinary role-play message whose connection is lost before `user_message_saved` is looked up the same way. It was saved if there
is a learner message newer than the latest one before the send, with the same words. This raises no `revision`. If the read overtakes
the server's write, a second send can still store it twice: accepted.

## 4. Guided practice

`useGuidedPractice` keeps the last `GuidedState` and a set of requests still running (`opening`, `goal`,
`swap`, `hint`, `check`, `reply`). Each finished request updates the state and leaves the set. An answer in
which `state_number` or `last_message_id` is lower than in the last one applied is ignored. The screen is a
pure function of these two and the redo state.

| Screen | Condition | Card | Box and microphone |
|---|---|---|---|
| Opening | `open`, request running, no token yet | "Starting the conversation…" | Off |
| Opening line arriving | `open`, tokens arriving | None | Off |
| Opening failed | `open`, error | "The conversation could not be started." and Retry | Off |
| G1 to G6, G9, G12 | `answer` | Goal, opened hints, Hint, Something else | On |
| Hint wait | `answer`, `hint` running | Goal, "Preparing a hint…", Hint off | On |
| Hint failed | `answer`, hint error | Goal, "The hint could not be loaded. Please try again.", Hint | On |
| Swap wait | `answer`, `swap` running | Goal, "Finding something else…", both buttons off | On. An attempt sent now drops the swap (FR-040) |
| Swap failed | `answer`, swap error | Goal and hints, "Another goal could not be loaded. This one is still here." | On |
| Goal wait | `goal`, request running | "Preparing your next goal…" | Off |
| G13 | `goal`, error | "Your next goal could not be loaded. The conversation is saved." and Retry | Off |
| G7 | `check` | Goal and hints. Hint works. Something else shows but is disabled. "Checking your meaning…" under the dashed attempt | Off |
| G7, failed | `decide`, `failed` | Feedback, Retry (main), Continue | On |
| G8 | `decide`, `missed` or `native` | Feedback, marks, Try again (main), Continue | On |
| G10 | Joined and accepted, no reply token yet | Tick and "Got it across" | Off |
| Reply wait | `reply`, request running, no token yet, and not G10: after Continue, or on a reopened chat | None. The transcript shows today's waiting indicator | Off |
| G11 | `reply`, tokens arriving | None | Off |
| Reply failed | `reply`, error | Error and Retry. Redo is on the message | Off |
| Redo open | Redo open, no attempt sent | `answered_goal` and its hints, Hint, no Something else | On |
| Redo attempt | Redo open, and `check` or `decide` | As G7, failed or G8, with `answered_goal`. Cancel in the strip | As that row |
| After Try again | The `DELETE` is not answered yet | The goal with its opened hints. No attempt, feedback or marks | On, but Send is off |
| After Cancel | The `DELETE` is not answered yet | The current goal with its hints, "Preparing your next goal…", or its Retry, from the latest state and the running requests | As that row, but Send is off |
| State unknown | A read of the state failed after a lost connection | As before, with "The connection was lost. Your words are still in the message box." and Retry, which reads the state again | On, but Send is off |
| Ended | `none` | None | Off |

- **Failures** of the opening, goal, hint, swap, check and reply show the sentence above, then the provider's own
  message when there is one (api §4). No other provider is tried (constitution VI).
- **Hint during a check** follows the wireframe. Hints hold no lock, so it does no harm. Something else would
  replace the goal being checked, so it is disabled there.
- **Opening the page**: `resume`, then the transcript, then follow `next_step`. If it is `check`, the attempt
  shows as in G7.
- **Polling**: whenever `next_step` is `check` and no check request is running, read the state every second. This
  covers a reopened chat and a lost connection. The 30-second deadline ends it.
- **A message the transcript lacks** (`latest_learner_message_id` is newer): load the transcript first, then
  follow `next_step`. This also holds on a reopened chat, when a poll finds that the attempt joined.
- **An attempt refused for its `round`**: read the state, keep the text in the box, and show the message.
- **A superseded reply**: remove the part shown, play nothing, read the state and the transcript, follow.
- While a redo is open, requests that finish for the newer goal update the state silently. They are not
  announced, and focus does not move.
- **A lost connection** in any guided request: read the state and follow data-model §6.
- `/reply` refused because a reply is being streamed (another tab, or a reload a moment ago): read the state
  every second, up to ten times, then show Retry.
- A new attempt may be sent in G8 without pressing Try again (FR-059, FR-062), so the box is on there.
- Suggested responses are never rendered. The Expression Helper, level control, Summary and learning
  tools are.
- Listen is left out when the voice is missing. `VoiceUnavailableNotice` shows, as today.

**Layout**: header, Summary bar, scrolling transcript, goal card, strip, composer. Only the hints scroll
inside the card. At 360 × 640 with every hint open, the goal's text and the message box both stay visible.

## 5. Motion (`index.css`)

| Moment | Class | Motion |
|---|---|---|
| Partner line | none | Tokens as they arrive |
| Goal | `motion-rise` | 16 px, 250 ms, after the partner's line is complete |
| Hint | `motion-open` | Downward, 150 ms |
| Recording | `pulse` (exists), `motion-wave` | Bars |
| Miss | `motion-mark` | Wavy underline, 600 ms |
| Met | `motion-tick` | 250 ms |
| Redo | `motion-dim` | To 45%, 150 ms |
| Replaced | `motion-fold` | 250 ms |

One global `@media (prefers-reduced-motion: reduce)` block turns off animation and transition everywhere,
including `pulse`, `spin` and `blink`, and smooth scrolling is chosen in code through one
`prefersReducedMotion()` helper. Steps that wait for an animation to end run at once. End states never
depend on motion: a dashed outline, a static wavy underline, the words "Got it across", dimmed text with a
strip that names the state, and static bars beside "Recording".

## 6. Focus and announcements

| Event | Focus | Announced |
|---|---|---|
| Words heard | Message box | Your words are in the message box. The low-confidence note, if shown |
| Redo | Message box | Redoing your last message |
| Cancel redo | Redo button | |
| Opening failed | Retry | The message |
| New goal | Message box, if focus was lost when it was turned off | You want to say: … |
| Opening, goal, hint or swap being made | Stays | The text on the card: "Starting the conversation…", "Preparing your next goal…", "Preparing a hint…" or "Finding something else…" |
| Goal could not be loaded | Retry | The message |
| Hint or swap failed | Hint, or Something else | The message |
| Hint opened | Stays on the button; after the third, the card | The new hint |
| Checking, also after reopening | | Checking your meaning… |
| Miss, native, failed | Main button | The feedback |
| Try again | Message box | |
| Accepted | | Got it across |
| Any error | | The message |

One polite live region per screen carries these. Partner lines keep today's behaviour.

## 7. Home, Settings, Past Chats

- The scenario card has Guided practice (outlined) and Start Chat (filled), and the text "Guided practice
  tells you what to say. You work out how." Refresh sits above the card beside "Today's Scenario". The
  custom scenario has the same two buttons and text.
- Settings has the switch "Review before sending" (`role="switch"`), saved with the form's Save.
- The chat header reads "Spanish · Buy a Train Ticket · Guided". Past Chats shows a "Guided" tag.
