# Feature Specification: Guided Speaking, Review and Redo

**Feature Branch**: `012-guided-speaking`
**Created**: 2026-12-24
**Status**: Draft
**Replaces**: the earlier draft of this file (guided practice only) and the `013-review-and-redo` draft
**Reference**: [wireframe/index.html](wireframe/index.html), approved by the user. Decisions: [brief.md](brief.md)
**Input**: User description: "You have something that you want to say in your native tongue, but now you need to translate it. I want a variation of role-playing: you're in a particular scenario and the prompt says you need to say this, and then you figure out how to say it. There can be help and aids. Beginning speakers have to be specific, whereas in role-playing they could just respond yes or no. The other part: speech to text doesn't always get it accurately, and when you click stop recording it is sent automatically. So maybe screening that before, but also an ability to redo, just for the last thing that you said and not for everything in the conversation."

## Overview

This feature has three parts:

1. **Review before sending.** What the app heard waits in the message box until the learner sends it.
   This covers role-play, guided practice and podcasts.
2. **Redo.** The learner can replace the last thing they said, and only that. This covers role-play and
   guided practice, not podcasts.
3. **Guided practice.** A new way to practise a scenario: the app says, in the learner's native
   language, what they want to say, and they work out how to say it.

Review and redo are built first, because guided practice uses both.

The approved wireframe is the reference for the finished app. Its words and data are samples, but its
control labels, feedback wording and behaviour are fixed. Screen IDs in brackets, such as [G7], point
to it. [brief] and [draft] mark requirements that come from the brief or from the replaced drafts. The
[traceability table](#wireframe-traceability) links every wireframe check to a requirement. A few
requirements also cite a screen for something it shows but does not list as a check.

**Terms**

- **Goal**: what the app tells the learner they want to say, in their native language.
- **Attempt**: what the learner sends to express a goal. It joins the conversation only when it is
  accepted or the learner chooses Continue.
- **Exchange**: one learner message and the partner's reply to it, if there is one.
- **Heard text**: words the app put in the message box from a recording.
- **Returned text**: words the app put back in the message box after Redo or Try again.
- **App text**: heard or returned text.
- **Join**: the point in the message box where typed text ends and app text begins. FR-005 defines it.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Learner checks what was heard before it is sent (Priority: P1)

The learner says "Quiero dos billetes a Sevilla". The app hears "billones", which means trillions.
Today that goes straight to the partner. Now the text appears in the message box first. The learner
fixes the word, or records again, and presses Send. A learner who prefers speed can turn this off in
Settings.

**Why this priority**: It stops the reported problem before it reaches the conversation, on every
spoken turn. Guided practice uses the same step.

**Independent Test**: In a role-play and in a podcast episode, record a message, confirm that nothing is
sent when recording stops, edit the text, send it, and confirm that the partner answers the edited
text. Turn the setting off and confirm that speech is sent when recording stops.

**Acceptance Scenarios**:

1. **Given** review is on, **When** the learner stops recording, **Then** the heard text is in the
   message box, focus is there, and nothing has been sent.
2. **Given** heard text is waiting, **When** the learner edits it and presses Send or Enter, **Then**
   the text as it now reads is sent.
3. **Given** heard text is waiting, **When** the learner records again, **Then** the new text replaces it.
4. **Given** heard text is waiting, **When** the learner clears the box, **Then** nothing is sent and
   the conversation is unchanged.
5. **Given** the learner typed "Hola," before recording, **When** the recording is heard, **Then**
   "Hola," is still there and the heard text follows it.
6. **Given** transcription confidence is low, **When** the heard text appears, **Then** the note "This
   may have been misheard. Check it before you send." shows, and Send still works.
7. **Given** review is turned off in Settings, **When** the learner stops recording, **Then** the speech
   is sent at once, and the choice is still off after the app restarts.

---

### User Story 2 - Learner redoes the last thing they said (Priority: P1)

The learner sent something misheard, or wishes they had put it differently, and the partner has
already replied. They press **Redo** on their last message. Its text returns to the message box, and
the old exchange dims. They fix it or record again and send it. The old exchange goes, and the partner
answers as if the first version was never said.

**Why this priority**: Review cannot catch everything, and one bad turn can derail the rest of the
conversation.

**Independent Test**: In a role-play, exchange three turns and redo the last. Confirm that the first
two are unchanged, the third is replaced, and later replies show no knowledge of the withdrawn version.

**Acceptance Scenarios**:

1. **Given** several learner messages and no reply arriving, **When** the learner looks at the chat,
   **Then** only their latest message offers Redo.
2. **Given** the learner pressed Redo, **When** the chat updates, **Then** the text is in the message
   box, the old exchange is dimmed, and "Redoing your last message" shows with Cancel.
3. **Given** a redo is open, **When** the learner cancels, **Then** the old exchange and any
   unsent text are exactly as before.
4. **Given** a redo is open, **When** the learner sends a new version, **Then** the old message, its
   reply and any correction notes are gone, and a new reply arrives unless Strict mode asks for another try.
5. **Given** a message was redone, **When** the chat is reopened, **Then** the withdrawn version does not
   come back, and the new message can be redone too.

---

### User Story 3 - Learner is told what they want to say (Priority: P1)

A beginner presses **Guided practice** on the "Buy a Train Ticket" card. The ticket agent greets them
in Spanish. Then a card above the message box says: "You want to say: Say that you want two tickets to
Seville for tomorrow morning." The learner works it out and says or types it. The agent answers what
they said, and a new goal follows from that answer.

**Why this priority**: This is the new kind of practice the user asked for. It is useful even before
hints and feedback exist.

**Independent Test**: Start a ready-made and a custom scenario as guided practice and complete five
goals in each. Each goal is in the native language, fits the partner's last line, and cannot be met
with a bare yes or no. Without Story 5, every attempt is accepted.

**Acceptance Scenarios**:

1. **Given** a scenario card, **When** the learner presses Guided practice, **Then** the partner opens in
   the practice language and then one goal appears in the native language.
2. **Given** a goal is showing, **When** the learner scrolls the chat or records, **Then** the goal stays
   visible above the message box.
3. **Given** the partner asked a yes or no question, **When** the next goal appears, **Then** it still
   needs a real sentence, such as "Say yes, and ask for one of them to be by the window."
4. **Given** the next goal cannot be loaded, **When** the learner presses Retry, **Then** the app tries
   again, and the partner's line has stayed in place.
5. **Given** a scenario card, **When** the learner presses Start Chat, **Then** ordinary role-play opens
   as it does today.

---

### User Story 4 - Learner gets just enough help when stuck (Priority: P2)

The learner knows "I want" but not "tomorrow morning". They press **Hint** and see key words with
meanings. **Next hint: how it starts** adds the start of a sentence. **Next hint: full phrase** adds
one way to say it, which they can hear. They then say it themselves.

**Why this priority**: Without help, a beginner who lacks a word is stuck, because a guided goal
cannot be sidestepped with "sí". Help in steps keeps them producing as much as they can.

**Independent Test**: On one goal, ask for all three hints. Confirm that each adds to the last, nothing
shows unasked, the full phrase can be heard, and nothing sends it or puts it in the message box.

**Acceptance Scenarios**:

1. **Given** a new goal, **When** it appears, **Then** no help is visible.
2. **Given** a goal, **When** the learner presses the hint button three times, **Then** key words, the
   start of a sentence and one full phrase appear in that order, and each stays visible.
3. **Given** the full phrase is showing, **When** the learner presses Listen, **Then** it is read aloud in
   the practice language.
4. **Given** any hints are open, **When** the learner is ready, **Then** they can speak or type.

---

### User Story 5 - Learner finds out whether the meaning came across (Priority: P2)

The learner says "Quiero dos billetes a Sevilla" and forgets the time. The app says "Nearly. You
didn't say when: tomorrow morning." and marks those words in the goal. They press **Try again**, add the
missing words and send. "Got it across" shows, and the conversation moves on by itself. They could
also have pressed **Continue**.

**Why this priority**: The learner knows the intended meaning, so the useful feedback is whether it came
across. It depends on Story 3.

**Independent Test**: For one goal, send a complete attempt in unexpected words, one with a grammar
slip, one with a detail missing and one off topic. Check each outcome, and that Continue works after
the last two and after a failed check.

**Acceptance Scenarios**:

1. **Given** an attempt was sent, **When** it is being checked, **Then** it looks different from a sent
   message and "Checking your meaning…" shows.
2. **Given** an attempt that expresses the goal in other words or with grammar slips, **When** it is
   checked, **Then** it is accepted, is marked "Got it across", and the partner replies without another
   press.
3. **Given** an attempt that misses part of the goal, **When** it is checked, **Then** the missing part is
   named and marked, and Try again and Continue are offered.
4. **Given** a missed goal, **When** the learner presses Try again, **Then** their words return to the
   message box, the attempt leaves the chat, and opened hints stay open.
5. **Given** a missed goal, **When** the learner presses Continue, **Then** the partner replies to the
   attempt as it was said.
6. **Given** the check fails, **When** the learner looks at the chat, **Then** the attempt is still there
   with Retry and Continue.

---

### User Story 6 - Learner redoes an answer in guided practice (Priority: P2)

The partner has replied and a new goal is showing, but the learner wants to put their last answer
better. They press **Redo**. The goal they were answering comes back with the hints they had opened,
and their words are in the message box.

**Why this priority**: The learner should be able to redo in every chat, and a redo makes no sense while
the card shows a different goal. It joins Stories 2 and 3.

**Independent Test**: Meet a goal with two hints open, then press Redo. Confirm that the goal and its two
hints return. Cancel and confirm that the newer goal returns. Redo again, send a new version, and
confirm that the exchange is replaced and a new goal follows from the new reply.

**Acceptance Scenarios**:

1. **Given** the partner has replied to an attempt, **When** the learner presses Redo, **Then** that
   attempt's goal returns with its opened hints, the text is in the message box, and Something else is
   not offered.
2. **Given** a redo is open, **When** the learner cancels, **Then** the old exchange and the newer goal,
   with its own opened hints, are as before.
3. **Given** a redo is open, **When** the new attempt is accepted or continued, **Then** it replaces the
   old exchange, and a new goal follows from the new reply.
4. **Given** the new attempt misses part of the goal, **When** the feedback shows, **Then** the old
   exchange is still there, dimmed, and the learner can try again, continue or cancel.

---

### User Story 7 - Learner swaps a goal that does not suit them (Priority: P3)

A goal is too hard, or odd for the scene. The learner presses **Something else** and gets a different
goal for the same moment.

**Why this priority**: A useful way out of a poor goal, but practice works without it.

**Independent Test**: Open a hint, swap the goal, and confirm that the new goal differs, fits the same
partner line and starts with hints closed.

**Acceptance Scenarios**:

1. **Given** a goal is showing and no redo is open, **When** the learner presses Something else,
   **Then** a different goal
   replaces it, its hints are closed, and the partner's line is unchanged.

### Edge Cases

**Review**

- **Nothing was heard, or transcription failed**: the message the app shows today appears. The message box,
  an open redo and the current goal stay as they were, and the learner can record again (FR-007).
- **Typed text and heard text are both in the box, and the learner records again**: everything
  before the join is kept, and everything after it is replaced (FR-004, FR-005).
- **The page is reloaded with unsent text in the box**: the text is lost, as typed text is today, and
  nothing was sent (FR-067).
- **In a podcast, the learner passes or ends the episode while heard text waits**: the text is dropped,
  as typed text is today, and nothing is sent.

**Redo**

- **The partner's reply failed**: the unanswered message offers Redo (FR-026).
- **The new version cannot be sent**: the old exchange stays, and the new text stays in the box (FR-025).
- **Strict correction is waiting for another try**: Redo replaces only the latest try, and Strict
  mode first returns to its state before that try (FR-027).
- **There is unsent text in the box when Redo is pressed**: it is set aside. Cancel brings it back,
  and it is discarded when the new version replaces the old exchange (FR-015, FR-017).
- **The withdrawn reply is being read aloud**: it stops (FR-028).
- **The learner saved words from the withdrawn exchange**: saved words stay saved (FR-019).
- **The Summary already covers the withdrawn exchange**: it is not shown again (FR-022).
- **The learner leaves or reloads during a redo**: the redo is dropped and the old exchange stays (FR-067).

**Guided practice**

- **The learner attempts the goal in their native language**: it is not accepted, and they are reminded
  to use the practice language (FR-060).
- **Review is off and the attempt may have been misheard**: the feedback says so (FR-061).
- **The learner wants to redo the last message in the middle of an attempt**: Redo waits until the
  attempt is no longer being checked or awaiting a decision, including after a failed check (FR-014).
- **The learner sends a new attempt after a miss or a failed check**: it replaces the earlier attempt
  (FR-059, FR-062).
- **End Chat is pressed during an attempt**: the chat ends at once, and the attempt is not part of it
  (FR-066).
- **The level changes during practice**: the current goal stays, and the next one follows the new level
  (FR-038).
- **The scene reaches a natural end**: goals move to a farewell or a likely follow-on need (FR-035).
- **The voice for the practice language is missing**: practice continues in text (FR-050).
- **The reply fails after an attempt was accepted**: the message stays, and Retry is offered (FR-063).

## Requirements *(mandatory)*

### Functional Requirements

**Review before sending**

- **FR-001**: With review on, stopping a recording MUST put the heard text in the message box and MUST
  NOT send it. [G6, R1]
- **FR-002**: The learner MUST be able to edit, clear, send or replace the text in the box. Only Send or
  Enter MUST send it, and what is sent MUST be the text as it then reads. [G6, R1, R2]
- **FR-003**: When heard text arrives, focus MUST move to the message box, and the arrival MUST be
  announced to assistive technology. [G6]
- **FR-004**: Recording again MUST keep everything before the join, as it now reads, and replace everything
  after it with the new heard text. What is replaced includes the learner's edits to the app text and
  anything they typed after it. [G6, R1, R4]
- **FR-005**: Text the learner typed before recording MUST be kept, with the heard text added after it. The
  message box has at most one join. Typed text comes before it and app text after it. If the box held no
  typed text, the join is at the start. If a space is needed between the two, the app adds one, before the
  join. A box with only typed text has no join, so all of it is kept and heard text goes after it. [R1]

  Each edit is judged from the text before it, the text after it and the join. The changed part is what is
  left once the longest shared ending, and then the longest shared beginning, are set aside. The first rule
  that fits applies:

  1. The edit removes or overtypes text after the join and leaves at most one character of the earlier app
     text there: the join is removed. All that remains is typed text.
  2. The changed part starts before the join and ends after it: the join moves to where the changed part
     starts.
  3. The changed part ends at or before the join, or is words inserted exactly at the join: the join moves
     with the text, so the new words are before it.
  4. Otherwise the change is after the join, and the join stays where it is.

  The one character in rule 1 is there because a letter typed over the app text can match its first or last
  letter, and then looks like a letter that was left.

  In these examples the second recording is heard as "quiero dos billetes":

  | Box before the edit (join shown as \|) | What the learner did before recording again | Rule | Box after recording again |
  |---|---|---|---|
  | Hola, \|quiero dos billones | Nothing | None | Hola, quiero dos billetes |
  | Hola, \|quiero dos billones | Added "Buenos días." before "Hola," | 3 | Buenos días. Hola, quiero dos billetes |
  | Hola, \|quiero dos billones | Changed "dos" to "tres" | 4 | Hola, quiero dos billetes |
  | Hola, \|quiero dos billones | Typed "por favor" at the end | 4 | Hola, quiero dos billetes |
  | Hola, \|quiero dos billones | Selected "Hola, quiero" and typed "Necesito" | 2 | quiero dos billetes |
  | Hola, \|quiero dos billones | Selected "quiero dos billones" and typed "necesito" | 1 | Hola, necesito quiero dos billetes |
  | \|quiero dos billones | Selected all and typed "Perdón," | 1 | Perdón, quiero dos billetes |
  | \|quiero dos billones | Cleared the box and typed "Perdón," | 1 | Perdón, quiero dos billetes |

- **FR-006**: When transcription confidence is low, the note "This may have been misheard. Check it
  before you send." MUST show with the heard text. It MUST NOT show otherwise, MUST NOT prevent
  sending, and MUST go when the text is sent, cleared or replaced. [R2]
- **FR-007**: When nothing is heard, or a transcription fails for any reason, the app MUST show the message
  it shows today and send nothing. The message box, an open redo and the current goal MUST stay as they
  were, and the learner MUST be able to record again. For speech with no words, today's message is "Could
  not understand audio. Please speak clearly and try again." [draft]
- **FR-008**: Text sent after review MUST be treated as what the learner meant to say, whether or not they
  changed it. Correction feedback MUST NOT be withheld, and Strict mode MUST NOT ask for a repeat,
  because of low transcription confidence. Speech sent without review MUST keep today's rule. [brief, draft]
- **FR-009**: Settings MUST offer a switch named "Review before sending", with the text "See and fix what
  was heard before it is sent. When this is off, speech is sent as soon as you stop recording." It MUST
  be on by default, including for existing learners, be saved like the other choices on that screen,
  and be remembered after a restart. [S1]
- **FR-010**: With review off, speech MUST be sent as soon as recording stops. It MUST be sent on its own:
  text before the join stays in the box, and everything after the join is removed. A box with only typed
  text keeps all of it. [S1]
- **FR-011**: Review and its setting MUST work the same in role-play, guided practice and podcasts. [R1, S1]
- **FR-012**: While recording, the microphone MUST become a red Stop button, and moving bars MUST take the
  place of the message box. This MUST be the same in role-play, guided practice and podcasts. [G5]

**Redo**

- **FR-013**: In role-play and guided practice, the learner's latest message, typed or spoken, MUST offer
  "Redo". No other message may offer it. [R3, G11]
- **FR-014**: Redo MUST NOT be offered in any of these cases: [R3, brief]
  - a reply is arriving
  - the learner is recording, or a recording is being processed
  - a message or attempt is being checked
  - a missed attempt awaits Try again or Continue
  - a failed check awaits Retry or Continue
  - the chat has ended
  - the chat is a podcast
- **FR-015**: Pressing Redo MUST put the message's text in the message box, move focus there, and show and
  announce "Redoing your last message" with "Cancel". Any unsent text MUST be set aside. [R4]
- **FR-016**: Until it is replaced, the old exchange MUST stay in the chat, dimmed. [R4]
- **FR-017**: Cancel MUST restore everything as it was before Redo was pressed: the old exchange, its
  correction notes and any unsent text that was set aside. When the new version replaces the old exchange,
  the set-aside text MUST be discarded, because the line it answered is gone. [R4]
- **FR-018**: While redoing, the learner MUST be able to edit the text or record again under the same
  review rules. [R4]
- **FR-019**: Sending the new version MUST remove the old message, its reply and everything derived from
  them, including correction notes, learning-tool results and reply audio. A new reply MUST then arrive,
  unless Strict mode asks for another try.
  Words the learner saved to vocabulary MUST stay. In guided practice FR-065 says when this happens. [R5]
- **FR-020**: Every message before the redone one MUST be unchanged, including the partner's opening
  line. [R5]
- **FR-021**: After a redo, the partner's replies, suggested responses, goals, hints and Summary MUST NOT
  use anything found only in the withdrawn exchange. [R5]
- **FR-022**: A saved Summary that covers a withdrawn exchange MUST NOT be shown again. A Summary that is
  open when the exchange is replaced MUST be replaced too. [brief]
- **FR-023**: After the chat is left and reopened, withdrawn versions MUST NOT come back, and the latest
  learner message MUST still offer Redo unless the chat has ended. Withdrawn versions MUST NOT show in Past
  Chats either. [R5]
- **FR-024**: The learner MUST be able to redo the new message too, with no limit. [R5]
- **FR-025**: If the new version cannot be sent, the old exchange MUST stay, the new text MUST stay in the
  box, the redo MUST stay open, and a plain message MUST say what happened. [draft]
- **FR-026**: If the new version was sent but the reply to it fails, the new message MUST stay, the
  withdrawn exchange MUST NOT return, and the new message MUST offer Redo. Any learner message whose
  reply failed MUST offer Redo. [draft]
- **FR-027**: After a redo in role-play, Strict mode's state MUST first return to what it was before the
  withdrawn message: the tries counted, and whether it was waiting for another try or for a repeat of
  unclear speech. The new message MUST then be handled like any other, including level and
  correction. [draft]
- **FR-028**: If the withdrawn reply is being read aloud, it MUST stop when the exchange is replaced.
  [draft]

**Starting guided practice**

- **FR-029**: The scenario card MUST offer "Guided practice" beside "Start Chat", with the text "Guided
  practice tells you what to say. You work out how." A custom scenario MUST offer the same two choices.
  Choosing guided practice MUST take one press. [H1]
- **FR-030**: "Start Chat" MUST be the only filled button in the card. "Refresh" MUST move above the card
  and work as it does today. [H1]
- **FR-031**: Start Chat MUST open today's role-play. Role-play MUST NOT change apart from redo and the
  review change, which includes the moving bars that replace the message box while recording (FR-012). [H1]
- **FR-032**: The chat header MUST show "Guided" after the language and scenario name. Past Chats MUST show
  that a conversation was guided. [G1, draft]

**Goals**

- **FR-033**: The partner MUST speak first. Then exactly one goal MUST be visible, in the conversation's
  native language, labelled "You want to say". [G1]
- **FR-034**: The goal card MUST stay above the message box while the chat scrolls and while the learner
  records. On a screen of 360 by 640 pixels with all hints open, the goal's text and the message box MUST
  both stay visible. The hints may scroll inside the card. [G1, G5]
- **FR-035**: Every goal MUST fit the scenario and follow from the partner's last line, and MUST NOT repeat
  a goal already met, continued or swapped in that conversation. When the scene reaches a natural end,
  goals MUST move to a farewell or a likely follow-on need. [G11, draft]
- **FR-036**: Every goal MUST need a full phrase or sentence with at least one specific detail or request.
  A goal that "yes", "no" or any single word could meet MUST NOT be shown. [G11]
- **FR-037**: A goal MUST NOT contain practice-language words, except names. [G1]
- **FR-038**: Goals, hints and partner lines MUST follow the learner's conversation level. At Beginner, a
  goal MUST be sayable in one short sentence. A level change MUST apply from the next goal. [draft]
- **FR-039**: Guided practice MUST NOT show suggested responses. The Expression Helper MUST stay
  available. [G1, draft]
- **FR-040**: While a goal is showing, the learner MUST be able to speak or type, whatever hints are open.
  While an attempt is being checked, while there is no goal to answer, or when one has just been met,
  the microphone and message box MUST be unavailable, except to redo a message. [G2, G7, G10, G13]
- **FR-041**: While a goal or hint is being prepared, the learner MUST see that it is, and it MUST be
  announced. [draft]
- **FR-042**: If a goal cannot be loaded, the card MUST say "Your next goal could not be loaded. The
  conversation is saved." and offer "Retry". The partner's line MUST stay. [G13]
- **FR-043**: "Something else" MUST replace the current goal with a different one that fits the same
  partner line. Its hints MUST start closed, and the partner's line MUST NOT change. It MUST NOT be
  offered while a redo is open. [G12]
- **FR-044**: If a different goal cannot be loaded, the current goal and its hints MUST stay, and a plain
  message MUST say so. [draft]
- **FR-045**: Guided practice, review and redo MUST work with every practice language and every
  conversation partner the app offers, with no language-specific behaviour. Goals, hints and checks MUST
  come from the partner the learner chose, never silently from another. [draft]

**Hints**

- **FR-046**: Hints MUST show only when asked for, one at a time, in three steps. The button MUST read
  "Hint", then "Next hint: how it starts", then "Next hint: full phrase", and MUST be gone after the
  third. [G1, G2, G4]
- **FR-047**: The first hint MUST list key words with their native-language meanings. [G2]
- **FR-048**: The second hint MUST add the start of a sentence, after "It could start:", below the key
  words. Earlier hints MUST stay visible. [G3]
- **FR-049**: The third hint MUST add a full phrase that expresses the goal, labelled "One way to say
  it". No control may send it or put it in the message box. [G4]
- **FR-050**: "Listen" MUST read the full phrase aloud in the practice language. If that voice is missing,
  Listen MUST NOT be offered, today's missing-voice notice MUST show, and practice MUST continue in
  text. [G4, draft]
- **FR-051**: If a hint cannot be loaded, the goal MUST stay, a plain message MUST say so, and the learner
  MUST be able to ask again. [draft]

**Checking the meaning**

- **FR-052**: While an attempt is being checked, "Checking your meaning…" MUST be visible and
  announced. [G7]
- **FR-053**: Until it is accepted or continued, an attempt MUST look different from a sent message, with
  a dashed outline, and MUST NOT be part of the dialogue. The partner MUST NOT know of it. [G7, G8]
- **FR-054**: An attempt MUST be judged on whether it expresses the goal's meaning, not on whether it
  matches the app's own phrase. Grammar slips that leave the meaning clear MUST NOT cause a miss. When
  the check is in doubt, the attempt MUST be accepted. [G8, G10, brief]
- **FR-055**: An accepted attempt MUST become a normal sent message marked "Got it across", and the goal
  card MUST show the same words. The partner's reply and the next goal MUST then follow with no
  press. [G10, G11]
- **FR-056**: The partner MUST answer what the learner actually said, not the goal or the app's
  phrase. [G8, G11]
- **FR-057**: When part of the meaning is missing or different, the feedback MUST name that part in the
  native language, as in "Nearly. You didn't say when: tomorrow morning.", and mark it in the goal's
  text. If nothing came across, the whole goal MUST be marked. "Try again" and "Continue" MUST both be
  offered, with Try again as the main button. [G8]
- **FR-058**: Continue MUST always work after a miss or a failed check. The attempt MUST become a normal
  sent message without "Got it across", and the partner MUST answer it as said. [G7, G8]
- **FR-059**: Try again MUST put the attempt back in the message box with focus there, remove it from
  the chat, clear the feedback and marks, and keep opened hints open. The returned text MUST replace
  everything after the join, such as heard text that was waiting. Text before the join, or text that is
  all typed, MUST stay in front of it, and the join is then where the returned text starts. Sending a
  new attempt without pressing Try again MUST replace the missed one, which leaves the chat. [G8, G9]
- **FR-060**: An attempt made in the native language MUST NOT be accepted. The feedback MUST remind the
  learner to use the practice language and mention Hint, with Try again and Continue. Nothing is marked
  in the goal. [draft]
- **FR-061**: When speech with low transcription confidence was sent without review and the attempt is not
  accepted, the feedback MUST also say that it may have been misheard. [draft]
- **FR-062**: If a check fails or takes longer than 30 seconds, the attempt MUST be kept, MUST NOT be
  called wrong, and "Retry" and "Continue" MUST be offered. Sending a new attempt instead MUST replace the
  one whose check failed, which leaves the chat. [G7]
- **FR-063**: If the partner's reply fails after an attempt was accepted or continued, the message MUST
  stay, and the learner MUST be offered Retry for the reply, as well as Redo. [draft]

**Redo in guided practice**

- **FR-064**: Pressing Redo MUST bring back the goal that the message answered, with the hints that were
  open for it. The newer goal MUST be set aside, and Cancel MUST bring it back with its own opened
  hints. "Something else" MUST NOT be offered until the redo ends. [G11]
- **FR-065**: The new version MUST be checked like any attempt. The old exchange MUST stay dimmed, and
  Cancel MUST stay available, until the new version is accepted or continued. Then the old exchange and
  the set-aside goal MUST go, and a new goal MUST follow from the new reply. [R4, R5, G11, brief]

**Leaving, reopening and the rest of the app**

- **FR-066**: End Chat MUST work at any moment. An attempt that was not accepted or continued MUST NOT join
  the conversation, and an open redo MUST leave the old exchange in place. An ended guided chat MUST
  show no goal. [draft]
- **FR-067**: Reloading or reopening a chat that has not ended MUST restore it as follows. [draft]

  | State when left | State when reopened |
  |---|---|
  | Goal showing, with or without hints | The same goal with the same hints open |
  | Recording, or unsent text in the box | Nothing was sent, and the box is empty |
  | Attempt being checked | The attempt, with its result, or with Retry and Continue |
  | Failed check awaiting a decision | The attempt, with Retry and Continue |
  | Missed goal awaiting a decision | The attempt and feedback, with Try again and Continue |
  | After Try again, before sending | The goal with its hints, and an empty box |
  | Accepted or continued, reply or next goal not yet there | The message, then the reply and goal, or Retry |
  | Goal could not be loaded | The partner's line, then a goal or Retry |
  | Redo open and not completed | The old exchange, not dimmed, and in guided practice the newer goal |

- **FR-068**: The goals of a guided conversation, their outcomes and the hints opened MUST be saved with it.
  "Got it across" MUST still show on accepted messages after reopening. [draft]
- **FR-069**: The per-message learning tools and the Summary MUST work in guided practice. Goals, hints and
  attempts that did not join the dialogue MUST NOT appear in the Summary or in Past Chats as something
  that was said. [draft]
- **FR-070**: The correction mode (Off, Gentle or Strict) MUST NOT add feedback in guided practice. [draft]

**Motion and accessibility**

- **FR-071**: The app MUST use this motion. [G1, G2, G5, G8, G10, G11, R4, R5]

  | Moment | Motion |
  |---|---|
  | A partner line arrives | It streams in |
  | A goal arrives | After the partner's line, the card rises 16 px over 250 ms |
  | A hint opens | It opens downward over 150 ms |
  | Recording | The Stop button pulses and the bars move |
  | A miss | The missing words gain a wavy underline over 600 ms |
  | A goal is met | The tick draws in over 250 ms, then the card gives way to the partner's reply |
  | Redo is pressed | The old exchange fades to 45% over 150 ms |
  | An exchange is replaced | It folds away over 250 ms, then the new reply streams |

- **FR-072**: When the device asks for reduced motion, all motion in FR-071 MUST be off. Every state MUST
  still be clear from its text, shape or colour. [G1, G2, G5, G8, G10, G11, R4, R5]
- **FR-073**: Every control MUST work by keyboard and have an accessible name. New goals, hints, check
  results, "Got it across" and errors MUST be announced. No state may be shown by colour alone. [draft]

### Key Entities

- **Message box text**: what is waiting to be sent: typed text, app text and the join between them, and
  whether the
  learner is redoing a message. Not saved.
- **Review setting**: whether speech waits for the learner before it is sent. One choice for the whole app.
- **Latest exchange**: the learner's latest message and the reply to it. The only part Redo affects.
- **Guided conversation**: a scenario conversation run as guided practice, with goals in order.
- **Goal**: its text, the partner line it follows, its status (current, met, continued, swapped or
  withdrawn) and how many hints were opened.
- **Hints**: the key words, sentence start and full phrase for one goal.
- **Attempt**: one try at a goal: what was sent, the result of the check and what was missing.

## Success Criteria *(mandatory)*

### Measurable Outcomes

**Review and redo**

- **SC-001**: With review on, 0 spoken messages reach the partner without the learner pressing Send or
  Enter.
- **SC-002**: When speech is heard correctly, sending takes exactly one more action than today. With review
  off, it takes no more than today.
- **SC-003**: A learner can replace a misheard message in under 15 seconds, not counting the partner's
  reply time.
- **SC-004**: In 20 test redos where the withdrawn exchange held a distinctive fact, 0 of the next three
  partner replies, and 0 Summaries, mention it.
- **SC-005**: In 100% of redos that are cancelled, abandoned or cannot be sent, the old exchange is intact.

**Guided practice**

- **SC-006**: Once a scenario is showing, one press leads to the first goal.
- **SC-007** (goal quality): In a review of 50 goals across at least five scenarios, at least 90% fit the
  partner's last line, none can be met with a bare yes, no or single word, and none contains
  practice-language words other than names.
- **SC-008** (meaning check): On a fixed set of 40 attempts, at least 18 of the 20 that express the goal are
  accepted, including varied wording and small grammar slips, and at least 15 of the 20 that do not are
  caught.
- **SC-009**: The median attempt in guided practice at Beginner has at least four words.
- **SC-010**: On the default local setup, the check result appears within 5 seconds of sending in 90% of
  cases, and the partner's reply and next goal within a further 8 seconds.
- **SC-011**: In 100% of test sessions, including ones where checks are wrong or fail, the learner can
  reach the next goal.
- **SC-012**: A five-goal guided session can be completed in every practice language the app offers.

**The approved design**

- **SC-013**: Every check and motion line in the traceability table passes in the finished app, screen by
  screen, in light and dark themes and at phone and wide widths.

**If a target is missed**: SC-004, SC-007, SC-008 and SC-010 depend on the default local model. They are
measured on that model before the feature is called finished. A missed target is reported with its
figures, and the experimental label is proposed. The user decides whether to accept it, as with
features 003, 005, 010 and 011.

**Changed by the user on 24 December 2026**: for now these checks run with Claude, because this machine is slow with
a local model. The targets on the default local model are reported as not measured, never as met.

## Assumptions

- The app chooses what the learner wants to say. The Expression Helper already serves the learner's own
  questions about how to say something.
- Like role-play, guided practice has no fixed length and ends when the learner ends it.
- Wrongly rejecting a good attempt is worse than missing a flaw. The default model over-corrects (003),
  so doubtful attempts are accepted and Continue is always there.
- "Reopening" a chat means reloading its page or returning to its address. Past Chats shows a role-play's
  transcript but does not continue it, and this feature does not change that.
- The wireframe leaves out some existing controls, such as Summary, the level control and the Expression
  Helper button. They stay as they are today.
- Withdrawn versions are discarded, not kept as alternatives.
- Words typed after app text are replaced by a new recording, unless all the app text was removed. The learner sees the result before sending,
  and with one join the outcome is always predictable.
- This feature does not make transcription more accurate. It lets the learner catch and fix mistakes.

## Dependencies

- Transcription confidence and the correction modes (003), conversation levels (005), practice languages
  and voices (006, 008), and podcasts and the Summary (007), as they work today.

## Out of Scope

- Redoing anything before the last learner message, or branching a conversation.
- Redo in podcasts, where several hosts may have spoken since and series remember what was said.
- Asking for a different partner reply without changing the learner's message.
- Playing back the learner's own recording, and pronunciation assessment.
- Guided goals in podcasts, and goals written by the learner.
- Scoring, streaks, or turning goals into flashcards.

## Wireframe Traceability

One row for each check and motion line in the approved wireframe, in its order. "M" marks a motion line.
The wireframe adds to every motion line that it is off when the device asks for reduced motion.

| Check | Wireframe text | Requirements |
|---|---|---|
| H1.1 | The scenario card offers both Start Chat and Guided practice. | FR-029 |
| H1.2 | Start Chat stays the only filled button. Refresh moves above the card to make room. | FR-030 |
| H1.3 | A custom scenario offers the same two choices. | FR-029 |
| H1.4 | Start Chat still opens today’s role-play, unchanged. | FR-031 |
| G1.1 | One goal is visible, in the native language, labelled “You want to say”. | FR-033 |
| G1.2 | The card stays above the message box while the chat scrolls. | FR-034 |
| G1.3 | No help is visible until asked for. | FR-046 |
| G1.4 | The goal shows no practice-language words except names. | FR-037 |
| G1.5 | There are no suggested responses on this screen. | FR-039 |
| G1.M | The partner’s line streams in. The goal card then rises 16px over 250ms. | FR-033, FR-071, FR-072 |
| G2.1 | Key words appear with their meanings. | FR-047 |
| G2.2 | The button now offers the next, bigger hint. | FR-046 |
| G2.3 | The learner can still speak or type. | FR-040 |
| G2.M | Each hint opens downward over 150ms. | FR-071, FR-072 |
| G3.1 | The start of a sentence is added below the key words. | FR-048 |
| G3.2 | Earlier hints stay visible. | FR-048 |
| G4.1 | The full phrase is labelled “One way to say it”. | FR-049 |
| G4.2 | Listen reads it aloud in the practice language. | FR-050 |
| G4.3 | No button sends the phrase or puts it in the message box. | FR-049 |
| G4.4 | The Hint button is gone. | FR-046 |
| G5.1 | The goal is readable during recording. | FR-034 |
| G5.2 | The microphone becomes a red Stop button. | FR-012 |
| G5.M | The stop button pulses, and the bars move while recording. | FR-012, FR-071, FR-072 |
| G6.1 | The heard text is in the message box and can be edited. | FR-001, FR-002 |
| G6.2 | Focus is in the message box. | FR-003 |
| G6.3 | Nothing is sent until Send or Enter. | FR-001, FR-002 |
| G6.4 | Recording again replaces the text. | FR-004 |
| G7.1 | A visible, announced status says the attempt is being checked. | FR-040, FR-052 |
| G7.2 | The attempt looks different from a sent message. | FR-053 |
| G7.3 | If the check fails, Retry and Continue are offered and the attempt is kept. | FR-058, FR-062 |
| G8.1 | The missing part is named in the native language and marked in the goal. | FR-057 |
| G8.2 | Try again and Continue are both offered. | FR-057, FR-059 |
| G8.3 | Continue always works, and the partner answers the attempt as said. | FR-053, FR-056, FR-058 |
| G8.4 | Grammar slips alone never lead to this state. | FR-054 |
| G8.M | The missing words in the goal gain a wavy underline over 600ms. | FR-057, FR-071, FR-072 |
| G9.1 | The earlier attempt returns to the message box. | FR-059 |
| G9.2 | It is no longer shown in the chat. | FR-059 |
| G9.3 | Hints already opened for this goal stay open. | FR-059 |
| G10.1 | The dashed attempt becomes a normal sent message marked “Got it across”. | FR-055 |
| G10.2 | No press is needed to move on. | FR-040, FR-055 |
| G10.3 | Different wording from the app’s own phrase is accepted. | FR-054 |
| G10.M | The tick draws in over 250ms. The card then gives way to the partner’s reply. | FR-055, FR-071, FR-072 |
| G11.1 | The reply answers what the learner actually said. | FR-055, FR-056 |
| G11.2 | The new goal follows from the partner’s last line. | FR-035 |
| G11.3 | “Yes” or “no” alone could never meet the goal. | FR-036 |
| G11.4 | The last message offers Redo, which brings its goal back. | FR-013, FR-064, FR-065 |
| G11.M | The reply streams, then the new goal rises in as in G1. | FR-071, FR-072 |
| G12.1 | A different goal replaces the first. | FR-043 |
| G12.2 | The partner’s line does not change. | FR-043 |
| G12.3 | Hints start closed again. | FR-043 |
| G13.1 | The message is plain and offers Retry. | FR-040, FR-042 |
| G13.2 | The partner’s line is still there. | FR-042 |
| R1.1 | Works the same in role-play and podcasts. | FR-001, FR-011 |
| R1.2 | The learner can edit, clear, send or record again. | FR-002, FR-004 |
| R1.3 | Typed text already in the box is kept when recording. | FR-004, FR-005 |
| R2.1 | The note shows only when transcription confidence is low. | FR-006 |
| R2.2 | Send still works. | FR-002, FR-006 |
| R3.1 | Only the learner’s latest message offers Redo. | FR-013 |
| R3.2 | Redo is unavailable while a reply is arriving. | FR-014 |
| R3.3 | Redo is not offered once the chat has ended. | FR-014 |
| R4.1 | The old message and its reply are dimmed, not removed. | FR-015, FR-016, FR-065 |
| R4.2 | Cancel restores them exactly. | FR-017 |
| R4.3 | Recording replaces the text in the box. | FR-004, FR-018 |
| R4.M | The old exchange fades to 45% over 150ms. | FR-016, FR-071, FR-072 |
| R5.1 | The old message, reply and any correction notes are gone. | FR-019, FR-065 |
| R5.2 | Earlier messages are untouched. | FR-020 |
| R5.3 | The partner never mentions the withdrawn words again. | FR-021 |
| R5.4 | Reopening the chat does not bring them back. | FR-023 |
| R5.5 | The new message can be redone too. | FR-024 |
| R5.M | The old exchange folds away over 250ms, then the new reply streams. | FR-019, FR-071, FR-072 |
| S1.1 | The setting is on by default and is remembered. | FR-009, FR-011 |
| S1.2 | When off, speech is sent as soon as recording stops. | FR-010 |
