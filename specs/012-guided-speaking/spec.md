# Feature Specification: Guided Speaking Practice

**Feature Branch**: `012-guided-speaking`
**Created**: 2026-12-24
**Status**: Draft
**Input**: User description: "In real situations you know what you want to say in your native tongue and have to work out how to say it in the language you are learning. I want a variation of role-playing: you are in a particular scenario, the prompt says you need to say this, and you figure out how to say it. There can be help and aids. It benefits beginners, who have to be specific and say they want to do a particular thing, where in ordinary role-play they could just answer yes or no."

## User Scenarios & Testing *(mandatory)*

In this document, a **goal** is the thing the app tells the learner they want to say, written in the
learner's native language. An **attempt** is what the learner says or types in the practice language
to express it.

### User Story 1 - Learner is told what they want to say and works out how to say it (Priority: P1)

A beginner chooses the "Buy a Train Ticket" scenario and starts it as guided practice. The ticket
agent greets them in Spanish. Below the greeting, a card says in English: "Say that you want two
tickets to Seville for tomorrow morning." The learner thinks, then says it in Spanish by voice or
types it. The agent answers what they said, in character, and a new goal appears that follows from
the answer: "Ask whether there is a cheaper train."

**Why this priority**: This is the feature. Being told the meaning and having to produce the words is
the practice ordinary role-play does not give, and it is useful without hints or feedback.

**Independent Test**: Start a scenario in guided practice and complete five goals. Each goal is in the
native language, fits the partner's last line, and cannot be met with a bare yes or no.

**Acceptance Scenarios**:

1. **Given** a scenario is shown, **When** the learner starts it as guided practice, **Then** the
   partner opens in the practice language and one goal appears in the native language.
2. **Given** a goal is showing, **When** the learner speaks or types an attempt that expresses it,
   **Then** the partner replies in character to what the learner said, and a new goal appears that
   fits that reply.
3. **Given** the partner has asked a yes/no question, **When** the next goal appears, **Then** it asks
   for a specific statement or question (for example, "Say no, and that you would prefer a window
   seat"), never only "Say yes".
4. **Given** a goal is showing, **When** the learner reads it, **Then** it contains no words of the
   answer in the practice language, except names such as places and people.

---

### User Story 2 - Learner gets just enough help when stuck (Priority: P2)

The learner knows how to say "I want" but not "tomorrow morning". They press **Hint** and see the key
words with their meanings. Still unsure, they press again and see how the sentence starts. A third
press shows a full way to say it, which they can also hear. They then say it themselves.

**Why this priority**: Without help, a beginner who does not know a word is stuck, and guided practice
cannot be sidestepped with "sí". Help in steps keeps the learner producing as much as they can.

**Independent Test**: On one goal, ask for help three times and confirm that each step reveals more
than the last, that nothing is revealed unasked, and that the learner still makes the attempt.

**Acceptance Scenarios**:

1. **Given** a new goal, **When** it appears, **Then** no help is visible until the learner asks.
2. **Given** a goal, **When** the learner asks for help repeatedly, **Then** they get in order: key
   words with meanings, the start of a sentence, and one complete way to say it.
3. **Given** the complete phrase is showing, **When** the learner chooses to hear it, **Then** it is
   read aloud in the practice language.
4. **Given** any help is showing, **When** the learner is ready, **Then** they still speak or type
   the attempt themselves; the app never sends the phrase for them.

---

### User Story 3 - Learner finds out whether they got the meaning across (Priority: P2)

The learner says "Quiero dos billetes a Sevilla" and forgets "tomorrow morning". The app says in the
native language what was missing and offers **Try again** and **Continue**. They try again and the
conversation moves on. When an attempt does express the goal, a brief confirmation appears and the
conversation carries on by itself.

**Why this priority**: The learner knows the intended meaning, so the most useful feedback is whether
it came across. It depends on Story 1.

**Independent Test**: For one goal, submit a complete attempt, one with a detail missing and one that
is off topic. Check the outcome of each, and that Continue works after the last two.

**Acceptance Scenarios**:

1. **Given** an attempt that expresses the whole goal in different words from the app's own phrase,
   **When** it is checked, **Then** it is accepted.
2. **Given** an attempt with understandable grammar mistakes, **When** it is checked, **Then** it is
   accepted, and a more natural way to say it may be shown without pausing the conversation.
3. **Given** an attempt that misses part of the goal, **When** it is checked, **Then** the learner is
   told what is missing and can try again or continue.
4. **Given** the learner disagrees with the check, **When** they choose Continue, **Then** the partner
   replies to their attempt exactly as it was said.

---

### User Story 4 - Learner swaps a goal that does not suit them (Priority: P3)

A goal is too hard, or odd for the scene. The learner presses **Something else** and gets a different
goal for the same moment in the conversation.

**Why this priority**: A useful way out of a poor goal, but practice works without it.

**Independent Test**: Swap a goal and confirm that the new one differs, still fits the partner's last
line, and that the conversation is otherwise unchanged.

**Acceptance Scenarios**:

1. **Given** a goal with no accepted attempt, **When** the learner asks for something else, **Then** a
   different goal replaces it and its help starts hidden.

### Edge Cases

- **The learner answers in their native language**: the attempt is not accepted; they are reminded to
  use the practice language and pointed to Hint.
- **Speech was not understood, or was transcribed with low confidence**: the learner is told it may
  have been misheard, not that they were wrong, and can record again.
- **The next goal cannot be produced**: the partner's line stays, and a plain message offers Retry.
- **The check cannot be completed**: the attempt is not lost or marked wrong; the learner can retry
  the check or continue.
- **The learner leaves partway through**: reopening shows the same conversation and current goal.
- **The level changes during practice**: the current goal stays, and the next one follows the new level.
- **The scene reaches a natural end** (the ticket is bought): goals move to a farewell or a plausible
  follow-on need rather than repeating earlier ones.
- **The voice for the practice language is missing**: practice continues in text with the existing
  missing-voice notice.

## Requirements *(mandatory)*

### Functional Requirements

**Starting and running**

- **FR-001**: Learners MUST be able to start any ready-made or custom scenario as guided practice,
  as a choice clearly separate from ordinary role-play.
- **FR-002**: Ordinary role-play MUST behave exactly as it does today.
- **FR-003**: Guided practice MUST show exactly one current goal at a time, written in the
  conversation's native language and visually distinct from the partner's lines.
- **FR-004**: Every goal MUST fit the scenario and the partner's most recent line, and MUST NOT repeat
  a goal already met in the same conversation.
- **FR-005**: Every goal MUST need a full phrase or sentence with at least one specific detail or
  request. A goal that a bare yes, no or single word would meet MUST NOT be shown.
- **FR-006**: A goal MUST NOT reveal practice-language wording, except proper names.
- **FR-007**: Goals, help and partner lines MUST follow the learner's conversation level. At Beginner,
  a goal MUST contain one idea and be sayable in one short sentence.
- **FR-008**: Learners MUST be able to attempt a goal by voice or by typing.
- **FR-009**: After an attempt is accepted or continued, the partner MUST reply in character to what
  the learner actually said, not to the goal or the app's own phrase.
- **FR-010**: Guided practice MUST work for every practice language the app offers, with no
  language-specific behaviour added for it.

**Help**

- **FR-011**: Each goal MUST offer help in three steps, revealed one at a time and only on request:
  key words with meanings, a sentence start, and one complete phrase.
- **FR-012**: The complete phrase MUST be playable aloud, and MUST be presented as one way to say it,
  not the only way.
- **FR-013**: The existing Expression Helper MUST stay available. Ready-made suggested responses MUST
  NOT be shown, because they would give the answer away.

**Feedback**

- **FR-014**: Each attempt MUST be checked for whether it expresses the goal's meaning, not whether it
  matches a stored phrase.
- **FR-015**: Grammar mistakes that leave the meaning clear MUST NOT cause an attempt to be rejected.
- **FR-016**: When part of the meaning is missing or different, the learner MUST be told which part, in
  the native language, and offered Try again and Continue.
- **FR-017**: The learner MUST always be able to continue after any attempt. No check may block them.
- **FR-018**: While an attempt is being checked, the learner MUST see that it is.
- **FR-019**: The correction mode setting (Off, Gentle, Strict) MUST NOT add a second round of feedback
  in guided practice.

**Continuity**

- **FR-020**: Learners MUST be able to replace the current goal with a different one.
- **FR-021**: The conversation, its goals, and their outcomes MUST be saved, and MUST be restored when
  it is reopened from history. History MUST show that it was guided practice.
- **FR-022**: The existing per-message learning tools and conversation Summary MUST work in guided
  practice. Goals and rejected attempts MUST NOT be presented as part of the dialogue in the Summary.
- **FR-023**: All controls MUST be usable by keyboard, and new goals and feedback MUST be announced to
  assistive technology.

### Key Entities

- **Guided conversation**: a scenario conversation run as guided practice; has goals in order.
- **Goal**: what the learner is asked to express at one moment: its text, position, status (current,
  met, continued, swapped) and how much help was revealed.
- **Attempt**: one try at a goal: what was said or typed, whether it expressed the goal, and what was
  missing.
- **Help**: the key words, sentence start and complete phrase for one goal.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A learner can go from the home screen to their first goal in no more than two actions
  once a scenario is showing.
- **SC-002**: In a review of 50 goals across at least five scenarios, at least 90% fit the partner's
  last line, and none can be met with a bare yes or no.
- **SC-003**: On a fixed set of 40 attempts (20 that express the goal, including varied wording and
  small grammar mistakes, and 20 that do not), at least 18 of the 20 good ones are accepted and at
  least 15 of the 20 others are caught.
- **SC-004**: The median learner attempt in guided practice at Beginner has at least four words.
- **SC-005**: On the default local setup, the check result appears within 5 seconds of an attempt in
  90% of cases, and the partner's reply and next goal within a further 8 seconds.
- **SC-006**: In 100% of test sessions, including ones where checks are wrong or fail, the learner can
  always reach the next goal.

## Assumptions

- The app chooses what the learner wants to say. Asking how to say something of the learner's own is
  already served by the Expression Helper.
- Like role-play, a session has no fixed length and ends when the learner ends it.
- Wrongly rejecting a good attempt is worse than missing a flaw, so doubtful attempts are accepted.
  Earlier features showed that the default local model over-corrects; Continue is the safeguard.
- The native language is the one the conversation already records.
- If the default local model misses SC-002 or SC-003, the feature may ship marked experimental, as
  features 003, 005 and 010 did.

## Dependencies

- Reviewing a transcription before it is sent, and redoing the last message, are specified separately
  in `013-review-and-redo`. Guided practice does not require them, but should use the same review step
  if it is available. Try again here applies to an attempt before the partner has replied.

## Out of Scope

- Scoring, streaks, or turning goals into flashcards automatically.
- Pronunciation assessment.
- Goals in podcasts.
- Learner-written lists of goals.
