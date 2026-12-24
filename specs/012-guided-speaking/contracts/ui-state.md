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
| Recording stops, words heard | `withHeardText`, focus the box, announce "Your words are in the message box." | Send the heard words alone, then `withoutAppText` |
| Recording stops, nothing heard or an error | Today's message. The box does not change | The same |
| Send or Enter | Sends the whole box, `is_reviewed: true` if `heard` | Same |
| Message accepted by the server (`user_message_saved` or an attempt's 200) | The box empties | |
| Message refused or connection lost | The box keeps its text (FR-025) | The heard words go in the box, so nothing is lost |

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

Opening a redo saves the box, and nothing else. Cancel puts the box back and closes the redo. In guided
practice it also deletes the attempt, if one was sent, and Send stays off until that is answered. What the screen then shows is worked out from the
latest server state and the requests still running, never from a copy of the old screen. So a goal that
arrived, or failed, while the redo was open shows correctly. If the attempt joined just before Cancel, the
client finds a newer `latest_learner_message_id`, shows the new version and does not restore the old one.

`canRedo` stays true while a goal, hint or swap is being made.

On success, in this order: stop audio (`src` null), remove the withdrawn notes and entries, clear the open
Summary and ask for it again after the new reply ends. The Summary gets a `revision` number that only a
redo raises, so ordinary role-play still never refreshes an open Summary.

If the server says that the message is no longer the latest, the client reloads the transcript. That
covers a connection lost just after the server had saved the redo.

## 4. Guided practice

`useGuidedPractice` keeps the last `GuidedState` and a set of requests still running (`opening`, `goal`,
`swap`, `hint`, `check`, `reply`). Each finished request updates the state and leaves the set. An answer in
which `state_number` or `last_message_id` is lower than in the last one applied is ignored. The screen is a pure function of these two and the redo state.

| Screen | Condition | Card | Box and microphone |
|---|---|---|---|
| Opening | `open` | None | Off |
| G1 to G6, G9, G12 | `answer` | Goal, opened hints, Hint, Something else | On |
| Hint wait | `answer`, `hint` running | Goal, "Preparing a hint…", Hint off | On |
| Hint failed | `answer`, hint error | Goal, "The hint could not be loaded. Please try again.", Hint | On |
| Swap wait | `answer`, `swap` running | Goal, "Finding something else…", both buttons off | Off |
| Swap failed | `answer`, swap error | Goal and hints, "Another goal could not be loaded. This one is still here." | On |
| Goal wait | `goal`, request running | "Preparing your next goal…" | Off |
| G13 | `goal`, error | "Your next goal could not be loaded. The conversation is saved." and Retry | Off |
| G7 | `check` | Goal and hints, no buttons. "Checking your meaning…" under the dashed attempt | Off |
| G7, failed | `decide`, `failed` | Feedback, Retry (main), Continue | On |
| G8 | `decide`, `missed` or `native` | Feedback, marks, Try again (main), Continue | On |
| G10 | Joined and accepted, no reply token yet | Tick and "Got it across" | Off |
| G11 | `reply`, request running | None from the first token | Off |
| Reply failed | `reply`, error | Error and Retry. Redo is on the message | Off |
| Redo open | Redo open, no attempt sent | `answered_goal` and its hints, Hint, no Something else | On |
| Redo attempt | Redo open, and `check` or `decide` | As G7, failed or G8, with `answered_goal`. Cancel in the strip | As that row |
| Ended | `none` | None | Off |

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
| New goal | Message box, if focus was lost when it was turned off | You want to say: … |
| Opening, goal, hint or swap being made | Stays | The text on the card: "Preparing your next goal…", "Preparing a hint…" or "Finding something else…" |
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
