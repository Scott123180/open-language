# Data Model: Guided Speaking, Review and Redo

**Feature**: `012-guided-speaking` | **Date**: 2026-12-24 | **Research**: [research.md](research.md)

Every change is additive: four new tables and two new columns. No existing row is rewritten, and no
column or table is dropped.

---

## 1. New columns (`_ADDITIVE_COLUMNS` in `app/database.py`)

| Table | Column | Default for existing rows | Use |
|---|---|---|---|
| `app_settings` | `review_before_sending BOOLEAN NOT NULL DEFAULT 1` | on (FR-009) | The review switch |
| `conversations` | `is_guided BOOLEAN NOT NULL DEFAULT 0` | not guided | Header, Past Chats, which screen opens (FR-032) |

`AppSettingsRecord` gains `review_before_sending: bool = True`. `ConversationRecord` gains
`is_guided: bool = False`, and `StorageProvider.create_conversation` gains `is_guided: bool = False`.

## 2. Existing table, changed use: `messages`

- **Reviewed text** (FR-008): when the request says `is_reviewed`, `transcription_confidence` is still
  stored and `is_low_confidence` is stored as `false`. Corrections read only `is_low_confidence`
  (`conversation_turns/corrections.py`), so no correction code changes.
- **Ids only grow**: a redo inserts the new learner message first and then deletes the old exchange, in
  one transaction. `messages.id` has no AUTOINCREMENT, so SQLite hands out the highest id plus one. The
  highest id is never deleted without a higher one already there, so an id is never used twice
  (research R3).

What goes with a deleted message:

| Derived thing | How it goes |
|---|---|
| Correction notes (`message_feedback`) | Foreign key, ON DELETE CASCADE (exists) |
| Learning-tool results (`learning_tool_results`) | CASCADE (exists) |
| Pause snapshot (§3) | CASCADE (new) |
| Reply audio, `<id>.wav` | The redo deletes that file from the configured cache folder (research R4) after the commit. Speech that finishes later, in the background or in the audio route, deletes its own (research R4) |
| Saved Summary (`conversation_summaries`) | Left in place, but never used: its `up_to_message_id` no longer names a message (exists, research R5) |
| Saved words (`vocabulary_items`) | Stay. They refer only to the conversation (FR-019) |
| Goals for the withdrawn reply | Marked `withdrawn` in the same transaction (§4) |

## 3. New table: `correction_pause_before` (corrections domain)

The Strict pause as it was just before each learner message (FR-027).

| Column | Type | Notes |
|---|---|---|
| `message_id` | INTEGER, primary key | FK `messages.id`, CASCADE |
| `consecutive_corrected_attempts` | INTEGER NOT NULL | |
| `awaiting_clarification` | BOOLEAN NOT NULL | |

- Written as soon as the learner message is stored, before the client hears of it, in every correction mode.
  So a mode change between turns is safe, and so is a client that leaves at the first frame.
- Read once, when that message is redone. `awaiting_retry` is not stored: it is derived from the messages
  today and stays so.
- A message from before this feature has no row. A redo of it starts from no tries counted and no repeat
  awaited.

## 4. New table: `guided_goals` (guided-practice domain)

| Column | Type | Notes |
|---|---|---|
| `id` | INTEGER, primary key | |
| `conversation_id` | INTEGER NOT NULL, indexed | FK `conversations.id`, CASCADE |
| `partner_message_id` | INTEGER NULL | FK `messages.id`, SET NULL. The line this goal follows |
| `text` | TEXT NOT NULL | In the native language |
| `details` | JSON NOT NULL | Two or three `{"kind": "when", "text": "tomorrow morning"}`. `kind` is null when the model gave one that is not in `DETAIL_KINDS` (§7). Each `text` is found in `text` above, ignoring case |
| `status` | VARCHAR(10) NOT NULL | `current`, `met`, `continued`, `swapped`, `withdrawn` |
| `level` | VARCHAR(12) NOT NULL | The conversation level when the goal was written. Its hints use the same level, so a level change applies from the next goal (FR-038) |
| `hints_opened` | INTEGER NOT NULL DEFAULT 0 | 0 to 3 |
| `hints` | JSON NULL | `{"words": [{"word", "meaning"}], "start", "phrase"}`. Filled by the first Hint press |
| `message_id` | INTEGER NULL | FK `messages.id`, SET NULL. The learner message that answered it |
| `created_at` | DATETIME NOT NULL | |

Status changes:

```text
            accepted                    redo, accepted
 current ─────────────▶ met ◀──────────────────────────┐
    │                    │                              │
    │  continued         └── redo, continued ──▶ continued
    ├───────────────────────────────────────────▶ continued
    ├── Something else ──▶ swapped
    └── its partner line was withdrawn ──▶ withdrawn
```

- At most one goal per conversation is `current`. It is shown, and can be answered, only if
  `partner_message_id` is the last message.
- A `current` goal whose line is not the last message is stale. The write that saves a new goal first sets it to
  `withdrawn`, in the same transaction. Two tabs can cause this: a second opening line is saved after the first
  one got its goal. Without this step the unique index (§5) would refuse every new goal for good.
- A redo re-uses the answered goal's row, with its hints. `message_id` moves to the new message, and the
  status becomes the new outcome.
- The first words of `text` give the goal's act, such as "Ask what" or "Say no" (research R9). It is worked
  out in code when needed and not stored.
- `swapped` goals of a withdrawn reply also become `withdrawn`.
- `withdrawn` goals are never shown, sent to a model or counted as a repeat (FR-021).

## 5. New table: `guided_attempts` (guided-practice domain)

The one attempt that has not joined the conversation. At most one row per conversation. A new attempt
overwrites it.

| Column | Type | Notes |
|---|---|---|
| `conversation_id` | INTEGER, primary key | FK `conversations.id`, CASCADE |
| `attempt_id` | VARCHAR(36) NOT NULL | Made by the client for each send, so it can recognise its own attempt after a lost connection |
| `check_number` | INTEGER NOT NULL DEFAULT 1 | Raised by Retry |
| `check_deadline` | DATETIME NOT NULL | 30 seconds after the send, or after Retry (FR-062) |
| `goal_id` | INTEGER NOT NULL | FK `guided_goals.id`, CASCADE |
| `content` | TEXT NOT NULL | |
| `input_source` | VARCHAR(10) NOT NULL | `voice` or `keyboard` |
| `transcription_confidence` | FLOAT NULL | |
| `is_low_confidence` | BOOLEAN NULL | False when reviewed |
| `state` | VARCHAR(10) NOT NULL | `checking`, `missed`, `native`, `failed` |
| `missing` | JSON NOT NULL DEFAULT `[]` | Indexes into the goal's `details`, and `"act"` (research R9) |
| `provider_message` | TEXT NULL | Why the check failed, in the provider's own words for the learner (`LLMError.user_message`). Null in every other case |
| `replaces_message_id` | INTEGER NULL | Set in a redo. FK `messages.id`, CASCADE |

```text
 send ─▶ checking ─┬─ accepted ─────▶ row deleted, message saved, goal met
                   ├─ part missing ─▶ missed ─┐
                   ├─ native words ─▶ native ─┼─ Continue ─▶ row deleted, message saved, goal continued
                   └─ error, 30 s ──▶ failed ─┘
 missed / native ── Try again ──▶ row deleted, text back in the box
 failed ── Retry ──▶ checking (check_number + 1, new deadline)
 any state ── a new attempt ──▶ replaced by it, checking
 any state ── Cancel redo, or the chat is opened with a redo unfinished ──▶ row deleted
```

**No lock is held while a model works on a check, goal, swap or hint.** The result is applied by one
conditional write instead:

| Result | Applied only if, in the same write transaction | Otherwise |
|---|---|---|
| Check | The row has the same `attempt_id` and `check_number`, is still `checking`, and its deadline has not passed. To join, also: the chat is active, and `replaces_message_id` is null or the learner's latest message | Thrown away |
| Goal | Its partner line is still the last message, no goal is `current` for that line (a stale one is withdrawn first, §4), the chat is active | Thrown away |
| Swap | The goal it replaces is still `current`, no attempt is pending, `round` (§5.1) is the same as when the swap began, the chat is active | Thrown away |
| Hints | The goal has none yet | The stored hints are used |
| Reply (`/reply`) | The learner message it answers is still the last message | Thrown away |

How each of these writes is done, in this order:

1. Take the write lock with the first statement. For guided writes that is always the statement that raises
   `state_number` (§5.1), run as SQL, not through an object. For `/message` and `/reply`, which do not touch the
   guided tables, it is the insert of the new message, followed by `flush()`. The app's sessions use
   `autoflush=False`, so nothing is locked before that.
2. Read the conditions as columns (`select(Conversation.status)`), or with `populate_existing`. `session.get()`
   and `select(Entity)` can return an object loaded before the model call, with old values.
3. If a condition does not hold, or the row is gone, roll back. That also undoes step 1.
4. Write the result and commit. The row was read under the lock, so no other request can have deleted it, and an
   update through the ORM cannot fail with `StaleDataError`.
5. Treat a foreign-key, unique or primary-key `IntegrityError` as "thrown away" too, for example when a line was
   deleted. Any other one is a defect and is raised.

A partial unique index, `guided_goals(conversation_id) WHERE status = 'current'`, makes two current goals
impossible.

A `checking` row past its deadline is read as `failed`. That also covers a restart, with no memory of what
was running.

**Two requests for the same goal**: `OncePerKey`, a small set of in-process locks, lets one request for a
given partner line work while others wait. A waiter then reads the saved state and returns that goal, so the
model works once. If the first one failed, the waiter tries itself. Hints and swap do the same, by goal. Only
requests for the same thing ever wait: Cancel, End Chat, hints and attempts do not.

### 5.1 New table: `guided_sessions`

Two counters for each guided conversation, both only ever raised.

| Column | Type | Raised by |
|---|---|---|
| `conversation_id` | INTEGER, primary key | FK `conversations.id`, CASCADE. The row is made by the first write that needs it |
| `state_number` | INTEGER NOT NULL DEFAULT 0 | Every write to the guided tables, as its first statement: `INSERT … ON CONFLICT(conversation_id) DO UPDATE SET state_number = state_number + 1` |
| `round` | INTEGER NOT NULL DEFAULT 0 | `resume`, and every `DELETE` of an attempt, also when there was none to delete, and every swap that is saved |

**Which answer is newer.** `GuidedState` carries `state_number` and `last_message_id`. Message ids only grow
(§2), so the second one covers replies, which the chat router writes. The server reads both before anything
else. The client ignores an answer in which either number is lower than in the last answer it applied.

**A cancel that overtakes its send.** Each attempt carries the `round` the client last received. The attempt is
stored only if that is still the round, checked in its write transaction; otherwise the answer is 409 and
nothing is stored. So a send that arrives after its own Cancel, or after the page was opened again, is refused. So is
one sent before the client saw the goal that a swap brought.
Send stays off after Cancel and after Try again until the `DELETE` is answered. That takes no model call. If the
connection is lost instead, Send stays off until the state has been read, which also brings the current `round`.

## 6. State and `next_step`

The server derives `next_step` from saved rows. The first match wins.

| Saved state | `next_step` | The client |
|---|---|---|
| Conversation completed | `none` | Shows no goal and no Redo |
| No messages | `open` | Asks for the opening line |
| Attempt `checking`, in time | `check` | Shows it with "Checking your meaning…". Whenever it has no check request running, reads the state every second |
| Attempt `missed`, `native` or `failed` | `decide` | Shows it with its feedback and buttons |
| Last message is the learner's | `reply` | Asks for the reply |
| Last message is the partner's, no current goal for it | `goal` | Asks for the goal |
| Otherwise | `answer` | Shows the goal with its opened hints |

Redo attempts count here like any other. There are two ways to read the state:

- **`POST …/resume`**, used once when the page opens. It deletes a redo attempt in any state, `checking`
  included, and then returns the state. A check still running for it finds no row, so it can no longer
  replace anything (FR-065, FR-067). The client loads the transcript after this call.
- **`GET …`** reads and changes nothing.

Whenever a state has a newer `latest_learner_message_id` than the client's transcript, also after a poll on a
reopened chat, the client loads the transcript first and then follows `next_step`.

### Every state and every way out

"Follow" means: do what `next_step` says. Every request ends in a new state, so each row has a way forward.

| State | Way forward | Reload or reopen | Redo pressed | Connection lost |
|---|---|---|---|---|
| Opening line arriving, or failed | Goal, or "The conversation could not be started." and Retry | `open`: asked for again | Not offered: no learner message | Error and Retry |
| Goal being written | Goal, or "could not be loaded" and Retry | `goal`: joins the running request, no second model call | Allowed. The goal is still saved when ready, but not shown | Read the state, follow |
| Goal could not be loaded | Retry | `goal`: tried again | Allowed | Retry |
| Goal showing, with hints | Send, Hint, Something else | `answer`: same goal, same hints, empty box | Allowed | The box keeps its text |
| Hint being made | Hint, or a message and Hint again | `answer`: hints open if they were saved | Allowed. Saved for its goal | Read the state, follow |
| Swap being made | New goal, or a message and the old goal. An attempt sent meanwhile drops the swap | `answer`: old or new goal, whichever is saved | Allowed. Once a redo attempt is sent, the swap is dropped | Read the state, follow |
| Checking | Accepted, missed, native or failed within 30 s | `check`: the attempt, then its result | Not offered | Read the state (below) |
| Missed or native | Try again, Continue, or a new attempt | `decide`: attempt and feedback | Not offered | Read the state, follow |
| Check failed | Retry, Continue, or a new attempt | `decide`: attempt, Retry and Continue | Not offered | Read the state, follow |
| Joined, reply arriving | Goal | `reply`: message, then the reply asked for again | Not offered | Error and Retry |
| Reply failed | Retry, or Redo | `reply`: tried again | Allowed | Retry |
| Ended | Nothing to do | `none`: no goal | Not offered | |

End Chat works in every row and waits for nothing. An attempt that has not joined can then never join, and a
goal still being written is thrown away.

While a redo is open:

| State | Way forward | Cancel | Reload or reopen | Connection lost |
|---|---|---|---|---|
| Redo open, nothing sent | Send, Hint | Old exchange, box text, and what `next_step` says now | Old exchange, newer goal | The box keeps its text |
| Redo attempt checking | Accepted, missed, native or failed | Row deleted, result ignored. As above | `resume` deletes the row. Old exchange, newer goal | Read the state (below) |
| Redo attempt missed or native | Try again, Continue, or a new attempt | As above | As above | Read the state, follow |
| Redo check failed | Retry, Continue, or a new attempt | As above | As above | Read the state, follow |
| Accepted or continued | The exchange is replaced. Reply, then goal | Too late: the new version stays, and the client shows it | `reply`: the new message, then its reply | Read the state, follow |

- **Cancel** shows the state as it is now, not as it was when Redo was pressed. If the newer goal was being
  written, the card shows "Preparing…", the goal, or its Retry, whichever is true. If the redone message had
  no reply, it shows the reply's Retry. Only the box text is a copy kept by the client.
- **Connection lost while sending an attempt**: the client reads the state.

  | The state has | So | The client |
  |---|---|---|
  | An attempt with its `attempt_id` | It arrived | Follows `next_step`. The box is empty |
  | A newer `latest_learner_message_id` than the client knows | It arrived and joined | Loads the transcript, ends the redo, follows `next_step` |
  | Neither | It never arrived | Puts the text back in the box, keeps an open redo, and says "Your message was not sent. It is still in the message box." |
  | No answer to this read either | Unknown | Puts the text back in the box, turns Send off, says "The connection was lost. Your words are still in the message box." and offers Retry, which reads the state again |

  If that later read finds the attempt, pending or joined, the first or second row applies, and the sent text leaves
  the box again: the box is as it was just after the send. If the learner has changed the box since, it stays.

- **Two rows of the FR-067 table meet** when a missed attempt belongs to a redo. The spec's edge case "the
  redo is dropped" decides it.

## 7. Values in code

| Name | Value | Use |
|---|---|---|
| `DETAIL_KINDS` | what, who, where, when, how many, how long, how much, why, how | Goal prompt and "You didn't say when: …" |
| `MIN_DETAILS`, `MAX_DETAILS` | 2, 3 | FR-036, and check latency |
| `GOAL_WRITING_ATTEMPTS`, `HINT_WRITING_ATTEMPTS` | 2 | One rewrite, then the failure state |
| `EARLIER_GOALS_IN_PROMPT` | 8 | The code check covers all of them |
| `BEGINNER_GOAL_MAX_WORDS` | 18 | FR-038 |
| `guided_check_timeout_seconds` (Settings) | 30 | FR-062. Sets `check_deadline` and the provider's own deadline |
| `ollama_request_timeout_seconds` (Settings, optional) | none; 30 for the check | Research R10 |
| `structured_temperature` (Settings, optional) | none; 0 for the check | Research R9 |
