# Research: Guided Speaking, Review and Redo

**Feature**: `012-guided-speaking` | **Date**: 2026-12-24 | **Spec**: [spec.md](spec.md)

Each section is a decision, its reason and what else was considered. Claims about existing code name the
file they were read in. Model figures were measured on this machine for this plan (R14).

---

## R1. Joining typed and heard text

**Decision**: one pure module, `frontend/src/services/messageBox.ts`, holds the text and the position of
the join, and applies FR-005's four rules. Role-play, guided practice and podcasts all use it.

**Why**: the rules depend only on the old text, the new text and the join, so a function without React can
be tested against the spec's table. A trial version gave the expected result for all eight rows, with
edits typed letter by letter and pasted, and for typing a word whose first letter matches the old text.

**Also considered**: two input fields (changes the approved screen); tracking the cursor (breaks for
paste, undo and dictation).

## R2. Reviewed speech and low confidence

**Decision**: the message request gains `is_reviewed`. When it is true, `is_low_confidence` is stored as
false and the confidence itself is still stored.

**Why**: `save_learner_message` sets that flag, and it is the only thing corrections read. Strict's repeat
request and Gentle's withheld recast both test it (`corrections/services/strategies.py`). Unreviewed speech
takes the same path as today, so FR-008 needs no change in the corrections domain.

**Also considered**: leaving the confidence out of a reviewed message. It works, but loses the fact that
the words were first misheard.

## R3. Redo cannot meet a reused id

**The problem**: `messages.id` has no AUTOINCREMENT (`models/message.py`). If the latest messages are
deleted first, SQLite gives their ids to the next ones. Reply audio is cached as `<id>.wav` and served at
`/api/audio/tts/<id>`. The saved Summary is matched by `up_to_message_id`. The live session is matched by
`m<id>`. A reused id could bring back the old audio, the old Summary and the old session.

**Decision**: insert the new learner message first, then delete the old exchange, in one transaction. The
highest id always belongs to a row that stays, so ids only grow and none is used twice. This covers the
disk, the browser cache, the Summary and the session together.

**Also considered**: AUTOINCREMENT (SQLite cannot add it without rebuilding the table, which is not
additive); random parts in file names and URLs (fixes the audio only); marking rows as withdrawn (every
reader of messages would have to filter them).

## R4. Reply audio

**The cache folder.** Today every writer uses `~/.open-language/tts_cache`, whatever the database. Message ids
start at 1 in each database, so a run on a scratch database would overwrite, and a redo would delete, the learner's
own audio. The folder therefore becomes `Settings.tts_cache_dir`, beside the configured database. With the default
database that is the same path as today. The writers and readers are `conversation_turns/speech.py`,
`routers/audio.py`, `flashcards/router.py`, `podcasts/host_routes.py` and `services/factory.py` (episode parts), and
later `phrase_speech.py`. A redo deletes only `<id>.wav` in that folder. It never deletes the path stored in a row,
because a copied database still points at the original files.

The integration tests also open the learner's real database at app start (`docs/architecture.md`, open items). With
this feature that would add its columns there. A root `tests/conftest.py` therefore points every test run at a
temporary database, and so at a temporary cache.

**Decision**: after the commit, the redo deletes the withdrawn messages' `.wav` files. Speech runs on a
worker thread and may finish later, so `_synthesize` in `conversation_turns/speech.py` checks that the
message still exists and deletes its own file if it does not. Today it would fail on the missing row in
`set_tts_path` and leave the file.

`_synthesize_and_cache` in `routers/audio.py` writes the same file and calls the same method when a line has no
audio yet. Both use one helper, `keep_speech`: `set_tts_path` returns None for a missing message, and the
helper then deletes the file. The route answers 404 "Message not found". It also reads the file itself and
answers with its bytes, because `FileResponse` opens the file later and would fail with a 500 if a redo
deleted it in between. The player always plays from the start, so nothing needs partial downloads.

The client stops playback by clearing the player's `src`.

**Why**: with R3 a leftover file could never be played, but FR-019 says that the audio goes.

## R5. Summary

**Decision**: no server change. `Summariser._usable_cache` already ignores a saved summary whose
`up_to_message_id` is not among the conversation's messages. After a redo that id is gone for good (R3), so
the summary is rebuilt from the messages that remain. This also covers a Summary being written while the
redo happens.

The client needs two changes. `useConversationSummary` keeps the old summary on screen while it loads a
new one, so a redo must clear it. `Chat.tsx` does not pass `lastMessageId`, so an open role-play Summary
never refreshes. A `revision` number that only a redo raises does both and leaves role-play as it is.

## R6. The live session

**Decision**: no change to the engine. A session is reused only if the turns it has seen are the start of
the saved history (`services/conversation/sync.py`). After a redo they are not, so the session is rebuilt
from saved history, for Ollama and Claude alike. A turn that failed or was cut off marks its session
broken, so a withdrawn message whose reply failed is forgotten too.

A test drives the engine with both session kinds and checks that the withdrawn text appears in nothing
sent to the model afterwards.

## R7. When the old exchange goes

| Moment | Role-play | Guided practice |
|---|---|---|
| Send refused or connection lost | Nothing changed | Nothing changed |
| Message saved | Old exchange deleted in the same transaction | Not yet: this is only an attempt |
| Attempt accepted or continued | | Message inserted, old exchange deleted, goals updated and attempt removed, in one transaction |
| Reply fails | New message stays, offers Redo | New message stays, offers Retry and Redo |

**Decision**: one low-level module, `services/storage/exchanges.py`, inserts a learner message and
withdraws an exchange without committing. `SQLiteStorageProvider` and the guided storage both use it, each
in its own transaction. The podcast storage already writes `messages` rows in its own transactions, so this
follows an existing pattern.

In role-play the insert is flushed first, so SQLite's write lock is held when the code checks, with fresh reads,
that the conversation is still active and that the replaced message is still the latest. A guided join starts with
the statement that raises `state_number`, which takes the same lock (data-model §5), and then makes the same checks. End Chat during a check therefore cannot leave an
attempt in an ended chat (FR-066).

**Also considered**: an event that each domain subscribes to. With foreign keys doing the correction notes
and learning tools, only two things are left to handle by hand, so events would be machinery without use.

## R8. Two things at once

**Decision**: a lock only for streamed replies, and conditional writes for everything else.

- **Replies**: one lock per conversation, refused at once with 409, as podcasts do
  (`podcasts/services/episode_lock.py`). The class moves to `conversation_turns` as `TurnLocks`. It covers
  `/message` and `/reply`, not `/open`, where a quick reload works today. When a client leaves, the generator is
  cancelled and the lock freed. The learner message stays unanswered: role-play offers Redo, and guided
  practice asks for the reply again.
- **Checks, goals, swaps and hints**: no lock across the model call. Each result is saved by one write that
  first checks that it is still wanted (data-model §5). An attempt has its own id, so a result can only reach
  the attempt it belongs to. Cancel, End Chat, a new attempt and a reload simply change or delete the row, and
  a late result then does nothing. Data-model §5 gives the exact order: the `state_number` statement, fresh reads, the result, commit.
- **A Cancel or reload that overtakes the send**: each attempt carries a round number, and Cancel, `resume`
  and a saved swap raise it (data-model §5.1).
- **The same goal asked for twice** (a reload, a second tab): the second request waits for the first and reads
  its goal, so the model works once.

A guided check is an ordinary JSON request, so it finishes even if the client has gone, and the reopened chat
finds its result. A redo attempt is the exception: opening the page deletes it, so its check has nothing left
to replace.

**Also considered**: holding the conversation lock during these calls. An earlier version of this plan did.
Cancel then left a dead call that blocked hints and new attempts for up to 30 seconds, and an abandoned redo
could still replace the old exchange.

**Ended chats**: neither `Chat.tsx` nor `POST /chat/{id}/message` checks whether a chat has ended. Only
redo and guided practice will refuse. Ordinary sending stays as it is, because FR-031 says that role-play
must not change.

## R9. Checking the meaning

**Decision**: each goal is stored with two or three details taken from its own text. The check asks one
yes or no question for each detail, and one for the language. The JSON keys are the details themselves
(`two_tickets`, `tomorrow_morning`, `in_spanish`), with five worked examples and temperature 0.

- All true: accepted. Any false: missed, and those details, or the act below, are the missing part. No text from the model has
  to be found in the goal, so the named part is always one that can be marked.
- `in_spanish` false: native-language attempt (FR-060).
- "Also true when you are not sure" is in the prompt. A key that is missing from a readable answer counts as
  true. An unreadable answer or an error is a failed check, never a miss.

**Measured** on 40 attempts at ten goals in Spanish, German and Italian (20 good, 18 with something missing,
2 in English), one run each:

| Version | Good accepted (target 18) | Bad caught (target 15 of 20) | Median | p90 |
|---|---|---|---|---|
| One verdict and the missing words | 13 | 10 | about 4.2 s | |
| Translate first, then judge | 1 | 18 | about 6.5 s | |
| Yes or no for each detail, long keys, no examples | 19 | 13 | 6.3 s | 6.9 s |
| A list of yes and no, with examples | 18 | 10 | 2.8 s | 3.5 s |
| Short keys, no examples | 16 | 15 | 5.6 s | 6.6 s |
| Short keys, with examples | 19 | 17 | 4.4 s | 5.6 s |
| The same, language question first | 16 | 18 | 5.4 s | 6.3 s |
| Keys are kinds (`when`, `where`), language last | 18 | 15 | 4.9 s | 5.9 s |
| **Keys are the details, language last** | **19** | **17** | **6.0 s** | **7.0 s** |

The last three rows also had five more attempts in reworded English. All seven English attempts were
recognised, and no good attempt was called English. In all 15 other misses that the chosen version caught, it
named a part that was really missing. In two of them it also named a part that had been said, and in three
it left out a second missing part.

What it still got wrong: "tres dias" was rejected as "three days"; Seville, "salad instead of fries" and
"cheaper" were left out without being noticed.

**Limits of these figures**: the prompt was tuned on this set, so they flatter it. The build must write a new
fixed set before touching the prompt. One run is not a rate. In the new set, goals and details come from the goal
writer, not from a person, and some attempts have the right details with the wrong act.

**The act.** Details alone cannot tell "Ask what time the next train to Seville leaves" from "Quiero un billete
para el próximo tren a Sevilla". So code reads the act from the goal's first words, and adds one more key:

| Goal starts with | Key | Marked | Feedback |
|---|---|---|---|
| Ask what, when, how, if, … | `asks_a_question` | Those two words | You didn't ask a question. |
| Say yes | `says_yes` | "Say yes" | You didn't say yes. |
| Say no | `says_no` | "Say no" | You didn't say no. |
| Anything else ("Say that…", "Ask for…") | none | | |

These goals also get one line about the act in the prompt, and a worked example of a question.

Measured on 19 new attempts at six goals (11 good, 8 with the right details and the wrong act or meaning):

| Version | Good accepted | Wrong act caught | Median |
|---|---|---|---|
| Details only | 9 of 11 | 2 of 8 | 5.2 s |
| With the act | 11 of 11 | 7 of 8 | 6.5 s |

- The one it missed was "Say that you do not want sugar…", where a key for "not" did not help. Without that key
  the same attempt was caught by its detail, so there is no such key.
- An attempt that only implies the act can be rejected: "Prefiero comer en el restaurante a las siete" for "Say
  no, and that you will eat in the restaurant" was. Two that implied yes were accepted.
- The act prompt was also tried on the 40 attempts above: 18 good accepted, 17 bad caught. The best mix is therefore the act prompt only
  for goals with an act, and the chosen prompt for all others. Put together from these runs, that gives 19 of 20
  and 17 of 20 on the 40, the same as before.

**Temperature**: the app sets none (`services/llm/ollama.py`), so Ollama uses its default, not the 0
measured here. A Settings value, `structured_temperature`, is unset by default and 0 in the provider copy
that the check gets. The factory already makes such a copy for corrections. Corrections and other
structured calls do not change. Claude Code has no such option and ignores it.

**Keys** are reduced to letters, digits and underscores, at most 64 characters and unique, because the
Claude API restricts tool property names. Whether Claude Code passes that limit on was not tested.

**Also considered**: comparing words with the goal to spot English (weak for reworded attempts); a language
detection library (a new dependency).

## R10. The 30-second limit

**Decision**: the check gets its own provider copy with a 30-second deadline, and the saved row has a
`check_deadline` 30 seconds after the send. Nothing waits in front of a check, so the time counts from the
send. A result after the deadline is thrown away, and the row reads as failed.

- **Ollama**: `ollama.Client` takes a `timeout`. The reviewer of this plan measured a client with 6 seconds:
  it stopped at 6.0 s, and the next call was not delayed. A Settings value, `ollama_request_timeout_seconds`,
  is unset by default, so every other call stays as it is.
- **Claude**: the structured deadline already exists, and the runner kills the process.

**Cancel and End Chat** do not stop a running check. It ends by itself, usually in about 7 seconds, and its
result is ignored. Until then it can slow the next model call. Stopping it early would need a register of
running calls, which is not worth it for that saving.

## R11. Goals

**Decision**: one structured call returns the goal and its details:
`{"goal": "…", "details": ["how many: two tickets", "when: tomorrow morning"]}`. Hints are not included.
Code then checks:

1. It is not empty, starts with a verb form such as Say, Ask or Tell, and fits the level's length.
2. At least two details are found in the goal, none inside another, and none is just yes or no. One detail
   means that one word might do (FR-036).
3. No practice language: no lower-case word with a non-English letter, and no two lower-case words in a row
   from the partner's line.
4. It is not a repeat of a met, continued, swapped or current goal, compared by shared words.

**The natural end** (FR-035). The prompt says: if the partner is saying goodbye, or the learner already has what the
scene is about, the goal is a farewell with a detail, such as "Say goodbye, and that you will come back on
Friday", or a likely follow-on need. The rules above hold for these goals too. Only the model can see that a scene is ending,
so the goal benchmark includes partner lines that end one, and a person judges them.

**The level** (FR-038). Each request reads the learner's current level. The goal's row stores it, and its hints use
the stored one. So after a level change the current goal and its hints stay, and the next goal follows the new
level.

A goal that fails is written once more. If that fails too, the learner sees "Your next goal could not be
loaded" and Retry (G13).

**Measured**:
- Goal alone, four Spanish Beginner scenarios, four turns each (16 goals): no repeat, no Spanish words.
  "Say that you want water" would have passed without rule 2.
- Details marked inside the goal's text with brackets: marks missing in several of 18 goals. Rejected.
- **Goal and details as separate fields**, 18 partner lines, nine scenarios, three languages, Beginner and
  Natural: 15 of 18 had two details found in the text, and none held practice-language words. Those three,
  and "a small beer" with "beer", would be rewritten. Median 10.6 s, longest 16.1 s, each with a cold
  prompt.

Read by eye, a few were odd for the scene ("ask for the total amount to be 17 euros"). Code cannot catch
that, so SC-007 needs a person to read 50 goals. The spec asks for 90%, and this sample suggests it will be
close.

**Also considered**: a pool of written goals for each scenario (cannot follow the partner's line, and has
none for custom scenarios); goal and reply in one call (breaks sessions and streaming, and lets the partner
see the goal, against FR-056).

Added on 25 Dec (FR-038): at Beginner the prompt asks for one statement or one question, and a goal that joins both is
refused (`GoalProblem.JOINED`).

## R12. Hints

**Decision**: the first press of Hint makes all three in one call: the phrase, and two or three pairs of
words and meanings. The start of the sentence is cut from the phrase in code. Presses two and three are then
instant, and the three always agree. Pairs whose words are not in the phrase are dropped. Fewer than two
left means one more try.

**Measured**: with named fields, 16 calls had a median of 17.2 s. With pairs, 9 calls had a median of 13.4 s,
and most pairs were useful ("aire acondicionado", "air conditioning"), though some were not ("a", "to"). A
prompt line and the length check on words should reduce those.

**Also considered**: making hints ahead of time while the learner thinks. It would hide the wait, but on one
graphics card it can hold up the check, and most goals may need no hint. It can be added later behind the
same endpoint.

Added on 25 Dec (FR-038): at Beginner the prompt asks for a phrase of one sentence. A longer one is used as it is: a second
call would keep the learner waiting for a small gain.

## R13. The partner and streaming in guided practice

**Decision**: guided practice uses role-play's own prompt, session and opening. A new
`POST /chat/{id}/reply` answers the messages that have no reply. The guided module never touches the engine,
and the partner cannot see goals, attempts or hints, because they are in tables that the prompt never reads
(FR-053, FR-056, FR-069).

Replies in guided practice and after a redo use `ConversationEngine.stream_live` (built in 011), so words
show as they are made. Ordinary role-play collects the whole reply first
(`conversation_turns/relay.py`), and that stays.

## R14. Speed, and SC-010

Machine: NVIDIA MX150 with 4 GB, `llama3.1:8b` with an 8,192-token window, partly on the CPU. It writes about
6 tokens a second, so the size of an answer decides the wait.

| Step | Measured | SC-010 |
|---|---|---|
| Check, no act | median 6.0 s, p90 7.0 s | 5 s in 90%: **missed** |
| Check, with an act | median 6.5 s, p90 9.1 s (cold starts included) | **missed** |
| Reply (Beginner) | median 5.8 s, longest 7.0 s | |
| Goal without details | median 6.8 s | |
| Reply, then goal without details, 12 pairs | median 13.2 s, longest 15.3 s | 8 s: **missed every time** |

With details the goal takes longer still, so expect about 15 s. A faster check exists (3.5 s at p90), but it
caught only 10 of 20, and SC-008 matters more to the learner.

What the design does about it:
- the reply streams, so something happens after a few seconds;
- the goal follows with "Preparing your next goal…";
- the prompts stay short, and a goal has at most three details;
- nothing else runs on the model at the same time.

This hardware is unlikely to meet SC-010. The spec's rule for a missed target applies: report the figures and
propose the experimental label. The user decides.

## R15. Strict mode after a redo

**Decision**: the corrections domain saves its pause state before each learner message
([data-model §3](data-model.md)). A redo replaces the exchange and puts the snapshot back in one transaction.
The new message is then handled like any other.

**Also considered**: working the earlier state out from saved notes. It cannot tell a release after two tries
from a correct answer.

## R16. Motion

**Decision**: CSS classes in `index.css` and one global reduced-motion rule. A search of `frontend/src` and
`index.html` for `reduced-motion` found nothing. `pulse`, `spin` and `blink` exist, and `Chat.tsx` scrolls
smoothly on every change, so the global rule and one helper for scrolling cover old motion as well.

**Also considered**: an animation library (no new packages allowed).

## R17. Tests and tools that must change

- **Playwright**: `PLAYWRIGHT_CHROMIUM_PATH` sets `launchOptions.executablePath`. Unset, the config is
  exactly as today. `/snap/bin/chromium` exists on this machine.
- **Tests that record**: three low-confidence tests in `corrective-feedback.spec.ts` cover speech sent without
  review. They keep every assertion and set review off in their settings. New tests cover the same
  situations with review on. Two in `practice-language.spec.ts` assert only the language sent for
  transcription, and keep passing.
- **Unit tests**: the confidence tests in `Chat.test.tsx` and the voice test in `PodcastEpisode.test.tsx` get
  the same treatment.
- **`npm run build`**: `tsc -b` has three old errors. The type `SeriesSettingName` is declared twice in
  `podcastsApi.ts`, and a form mock in `EpisodeSettings.test.tsx` lacks `reset`. A small first task fixes them.
