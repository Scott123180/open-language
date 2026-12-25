# Contracts: HTTP and SSE

**Feature**: `012-guided-speaking` | **Data model**: [../data-model.md](../data-model.md)

Changes to existing endpoints are additive. Errors are FastAPI's `{"detail": "…"}` with a plain sentence.

## 1. Settings

`GET` and `PUT /api/settings` gain `review_before_sending: boolean`. In `PUT` it is optional, and leaving
it out keeps the stored value.

## 2. Conversations

- `POST /api/conversations` accepts `is_guided: boolean` (default `false`).
- `ConversationResponse` gains `is_guided`, in every endpoint that returns it.

## 3. Learner messages

`LearnerMessageRequest`, used by role-play and podcasts, gains `is_reviewed: boolean` (default `false`).
A client that leaves it out gets today's low-confidence rule.

### `POST /api/chat/{id}/message` (role-play)

```json
{"content": "Quiero dos billetes", "input_source": "voice", "transcription_confidence": 0.41,
 "is_reviewed": true, "replaces_message_id": 8}
```

`replaces_message_id` makes it a redo. The frames are today's: `user_message_saved`, then `feedback` if
any, `token` …, and `done`. When `user_message_saved` arrives, the old exchange is already gone. Any
failure before that frame has changed nothing (FR-025). An `error` frame after it means that the reply
failed and the new message stays (FR-026).

| Status | When | `detail` |
|---|---|---|
| 404 | No such conversation | Conversation not found |
| 409 | Another message is being answered | A reply is still on its way. Wait for it to finish. |
| 409 | `replaces_message_id` is not the learner's latest message | Only your latest message can be redone. |
| 409 | Redo in an ended chat | This conversation has ended. |
| 409 | The conversation is guided | Guided practice takes attempts, not messages. |

An ordinary message to an ended role-play is accepted, as it is today (FR-031).

### `POST /api/chat/{id}/reply` (new)

For guided conversations only. Streams the partner's reply to the learner messages that have none. Frames: `token` …, `done` or `error`.
Guided practice calls it after an attempt joins, and again for Retry (FR-063). It adds no correction
(FR-070).

- 409 "This is not a guided conversation." for a role-play. There, Redo is the way on after a failed reply (FR-026).
- 409 "There is no message to answer." when the last message is the partner's.
- 409 when the conversation has ended.
- 409 "A reply is still on its way. Wait for it to finish." when one is being streamed.
- The reply is stored only if that learner message is still the last one. If it is not, the last frame is
  `{"done": true, "message_id": null, "is_superseded": true}`. The client then removes the part it showed,
  plays nothing, reads the state and the transcript, and follows `next_step`.

### Streaming

`/open` and `/reply` in a guided conversation, and `/message` in a redo, send tokens as the model
produces them. If a reply fails part-way, the client removes the part it showed; nothing was stored.
Ordinary role-play keeps today's delivery.

## 4. Guided practice (`/api/guided/{conversation_id}`)

Every endpoint except speech returns the same `GuidedState`, as it is when the request ends. A request whose
result was thrown away (data-model §5) also returns the current state, with 200.

```json
{
  "next_step": "answer",
  "goal": {
    "id": 5,
    "text": "Say that you want two tickets to Seville for tomorrow morning.",
    "hints_opened": 1,
    "hints": {"words": [{"word": "dos billetes", "meaning": "two tickets"}], "start": null, "phrase": null}
  },
  "answered_goal": {
    "id": 4,
    "text": "Say hello, and that you want to go to Seville.",
    "hints_opened": 0,
    "hints": {"words": [], "start": null, "phrase": null}
  },
  "attempt": null,
  "outcomes": {"8": "met"},
  "latest_learner_message_id": 8,
  "last_message_id": 9,
  "state_number": 14,
  "round": 2,
  "joined": null
}
```

| Field | Meaning |
|---|---|
| `next_step` | `open`, `check`, `decide`, `reply`, `goal`, `answer` or `none` (data-model §6). Never says that the server is busy |
| `goal` | The current goal, or null. `hints` holds only what has been opened |
| `answered_goal` | The goal that the learner's latest message answered, for a redo. Same shape as `goal`. Null only when there is no learner message yet, or the chat has ended |
| `attempt` | The attempt that has not joined, or null (below) |
| `outcomes` | Message id to `met` or `continued`, for "Got it across" |
| `latest_learner_message_id` | Lets the client see that a message joined without it hearing so |
| `last_message_id`, `state_number` | Tell which of two answers is newer (data-model §5.1) |
| `round` | Sent back with each attempt (data-model §5.1) |
| `joined` | Set only in the response that added the message: `{"message_id": 12, "content": "…", "withdrawn_message_ids": [8, 9]}` |

```json
"attempt": {
  "attempt_id": "0b9f…",
  "content": "Quiero dos billetes a Sevilla.",
  "state": "missed",
  "feedback": "Nearly. You didn't say when: tomorrow morning.",
  "marks": [{"start": 45, "end": 61}],
  "replaces_message_id": null
}
```

`state` is `checking`, `missed`, `native` or `failed`. `feedback` is null while checking. For a failed check it is the fixed sentence of §5, followed by the provider's
own message if there is one, for example "Ollama is not running. Start it and try again." `marks` are
character ranges in the goal's text. They are empty for `checking`, `native` and `failed`, and cover the whole
text when nothing came across.

| Endpoint | Body | Does |
|---|---|---|
| `POST …/resume` | | Used once when the page opens. Drops an unfinished redo attempt, also one being checked, and returns the state |
| `GET …` | | The state. Changes nothing. Used every second while `next_step` is `check` and no check request is running, and after a lost connection |
| `POST …/goal` | | Makes the goal for the last partner line, or returns the one it has. Also Retry. A second request waits for the first and gets the same goal |
| `POST …/goal/swap` | `{"goal_id": 5}` | "Something else". On failure the current goal stays. If that goal is no longer current, returns the state. A saved swap raises `round` |
| `POST …/goals/{goal_id}/hints` | `{"opened": 2}` | Opens hints up to this number, for the current or answered goal. Repeating it is safe. For any other goal of this chat, changes nothing |
| `GET …/goals/{goal_id}/speech` | | WAV of the full phrase. 409 before hint 3 is open |
| `POST …/attempts` | As §3's message, plus `attempt_id` and `round`, and `replaces_message_id` for a redo | Checks an attempt, replacing any pending one. Returns when the check ends |
| `POST …/attempts/{attempt_id}/check` | | Retry after a failed check, with a new 30 seconds. If the attempt is not `failed`, changes nothing |
| `POST …/attempts/{attempt_id}/continue` | | The attempt joins as it was said. If it is still `checking`, changes nothing |
| `DELETE …/attempts/{attempt_id}` | | Try again and Cancel, in any state |

The last three name the attempt, so a late press can never act on a newer one. If the attempt is gone, they
return the state and change nothing, except that `DELETE` still raises `round` (data-model §5.1).

No endpoint here waits for, or is refused because of, a check, goal, swap or hint in progress. The one
exception is a second request for the same goal, swap or hints, which waits for the first.

After an attempt joins, `next_step` is `reply`. The client calls `/chat/{id}/reply` and then `…/goal`.

| Status | When | `detail` |
|---|---|---|
| 404 | Not found, or not a guided conversation | Conversation not found |
| 404 | `goal_id` is not a goal of this chat | Goal not found |
| 409 | Ended before the request came (`resume` and `GET` still answer) | This conversation has ended. |
| 409 | An attempt while a reply is being streamed | A reply is still on its way. Wait for it to finish. |
| 409 | An attempt that is not a redo, with no current goal | There is no goal to answer yet. |
| 409 | An attempt with an old `round` | The chat has changed. Check it and send again. |
| 409 | A swap while an attempt is pending | Finish this attempt first. |
| 409 | Speech before hint 3 is open | Open the full phrase first. |
| 409 | Redo of a message that is not the latest | Only your latest message can be redone. |
| 422 | Empty attempt | FastAPI's validation error |
| 502 | The model answered, but its goal or hints could not be used, also after the rewrite | The answer could not be used. |
| 503 | The provider failed while making a goal, hint or swap | The provider's own message, through the app's `LLMError` handler |
| 503 | The voice is missing (speech) | Today's missing-voice message |

For a goal, hint or swap the client always shows the fixed sentence of ui-state §4. After a 503 it adds `detail`,
so the learner also reads what to do. After a 502 it adds nothing.

A failed check is not an HTTP error. It returns 200 with `attempt.state = "failed"`, because the attempt
was kept.

## 5. Feedback wording (built in code, never by the model)

| Case | Text |
|---|---|
| One part | Nearly. You didn't say when: tomorrow morning. |
| Two or more parts, not all | Nearly. You didn't say when: tomorrow morning, or where: Seville. |
| Kind unknown | Nearly. You didn't say "by the window". |
| Act: a question was the goal | Nearly. You didn't ask a question. |
| Act: yes or no | Nearly. You didn't say no. |
| Yes or no, and a part | Nearly. You didn't say no, or where: outside. |
| Yes or no, and two parts, not all | Nearly. You didn't say no, or when: tomorrow, or where: outside. |
| A question, and a part | Nearly. You didn't ask a question, or say when: tomorrow morning. |
| A question, and two parts, not all | Nearly. You didn't ask a question, or say when: tomorrow morning, or where: Seville. |
| A question, and a part of unknown kind | Nearly. You didn't ask a question, or say "by the window". |
| Yes or no, and a part of unknown kind | Nearly. You didn't say no, or "by the window". |
| Kind unknown, not first in the list | Nearly. You didn't say when: tomorrow morning, or "by the window". |
| The detail starts with its kind | Nearly. You didn't say when the job starts. |
| Every detail, with or without the act | Not yet. This goal did not come across. |
| Native language | That was in English. Try it in Spanish. A hint can help. |
| Failed check | Your meaning could not be checked. Your words are kept. |
| Added to a miss or a native-language attempt when `is_low_confidence`, never to a failed check | It may also have been misheard. |

## 6. Python interfaces

- `StorageProvider.replace_latest_exchange(conversation_id, replaced_id, new: LearnerMessageDraft, alongside=None) -> ReplacedExchange`.
  `alongside(new_message_id)` runs while both messages exist; what it writes without committing is saved or
  undone with the exchange.
  `conversation_id` comes from the URL, so a message of another chat can never be replaced. It changes nothing and
  raises `ConversationEndedError` if the chat has ended, or `NotLatestMessageError` if `replaced_id` is not the
  latest learner message of that chat.
  - `LearnerMessageDraft`: `content: str`, `input_source: str`, `transcription_confidence: float | None`,
    `is_low_confidence: bool | None`. The role is always the learner's.
  - `ReplacedExchange`: `message: MessageRecord`, `withdrawn_message_ids: tuple[int, ...]`.
- `CorrectionStorageProvider.save_pause_before(message_id, state)` and `get_pause_before(message_id)`.
- `CorrectionStorageProvider.restore_pause_before(conversation_id, replaced_id, new_id)`: puts the pause back to
  what it was before `replaced_id`, and saves the same for `new_id`. Never commits: pass it as `alongside`.
- `GuidedStorage` (ABC, `app/guided_practice/services/storage.py`): goals, the attempt, and `join(…)`.
- `app.guided_practice` exports `router` only.
- `StorageProvider.save_reply_to(message_id, content) -> MessageRecord | None`: None if that message is no
  longer the last one.
- `StorageProvider.set_tts_path` returns None, instead of failing, when the message is gone.
- `app.conversation_turns` exports, in addition: `TurnLocks`, `HeldTurn`, `relay_live_reply`,
  `keep_speech` (stores the path, or deletes the file if the message is gone) `discard_speech(message_id)`, and
  `discard_withdrawn_speech(message_ids)` after a redo, which only logs a file it cannot delete. Speech is made in the
  background, so it opens storage of its own through a `StorageOpener` (`services/storage/base.py`).
- `Settings.tts_cache_dir`: the `tts_cache` folder beside `db_path`. Every reader and writer of speech uses it.
