# Progress: 012 guided speaking, review and redo

**Stage**: finished, 25 Dec. The last full wireframe pass at `154d077`: 20 of 20 screens, all 72 rows (65 again, 7 that need a live model from `339d44c`).

Finished and passed review: 0, 1A, 1B, 2A to 2C, 3A to 3C, 4A to 4D, 5A, 6A and 6B (6B: one round, four minor findings; three are being fixed by the backend builder as part C, the fourth is noted in `measurements.md`). The evaluation set does not change any more.

4C and 4D passed in one round with seven minor findings, which the frontend builder fixes together with 4E.

Built and passed review: 7A (`6d7cc63`), the server side of 8 (`b8bebc9`), the leaked connection (`1faf106`), 6B's three small fixes (`7d237bc`). 2217 affected backend tests pass. Two minor findings (missing cells in the state-table test; some requests taken for questions) follow after the benchmarks as part E.

4E and 5B passed review, with the seven findings on 4C and 4D confirmed fixed. Six new minor findings, and moving the level control below the header on phones, are being fixed with 6C (part F).

6C (meaning check screens), part F, 9A and part E passed review. Two minor findings on 6C are being fixed with 7B (part H).

Part G (Beginner goals in one short sentence, FR-038; a test that could fail by chance) passed review (`068a4f4`). Three minor findings are fixed as part I, which the last review covers: good goals with a short opening are refused, abbreviations count as sentence ends, and the second hint call is dropped.

7B (guided redo) and the screens of 8 (Something else): review round 1 says fix first. SERIOUS: Cancel can leave an earlier attempt of the same redo pending, and Continue then replaces the exchange that the learner kept (`redoSteps.ts`). Two minor ones: withdrawn words left in the box; a redo attempt shown on the newer goal in a second tab. Fixed as part K. Part H is confirmed. Every screen is built.

Part J (backend): a swap raises `round`, so that an attempt meant for the old goal is refused. Built; the last review covers it. Known limit: with the same chat open in two tabs, an answer from the older tab is checked against the newer goal. It then shows that goal with Try again. Closing this needs a goal id on each attempt.

`CLAUDE.md` is not edited: the text it would need goes into the final report, like that for `README.md`.

9B (scrolling to the dimmed message, layout and motion specs, design system) and part M are committed. 9B passed review with five minor findings, fixed in parts N and P (`cbadd78`).

The whole backend passed its last review (`d418a36`, no serious findings). Four small touches follow as part M.

Part K passed review round 2 with three minor findings. Two are fixed as part N (a version reported as not sent that arrives late; edited text lost when another tab replaced the exchange). The third is a two-tab limit: Something else fails without a reason while another tab has a redo attempt waiting.

The browser tests that failed by chance (`guided-redo.spec.ts:137`, `chat.spec.ts:341` and `:345`) all ran out of time in page loads. Each load waits for the Google web font, which took 10.3 s in one of three requests. Part N blocks it for every spec.

**Full suites (T159)**, in the working tree with the user's five files:

| Check | Baseline (`1a3de99`) | Now |
|---|---|---|
| Backend tests | 4958 passed, 98.34% covered | 6196 passed, 0 skipped, 98.65% (at `be2213b`; no backend file changed since) |
| ruff, black | clean | clean |
| Vitest | 952 passed | 1548 passed, 98.34% covered (at `8dd03f6`) |
| Playwright | 368 passed | 605 passed (at `8dd03f6`) |
| ESLint, `tsc -b`, build | clean, 3 old type errors | clean |

After that only `154d077` changed two styles (part S). Its affected tests passed: 887 Vitest, 124 Playwright.

`/speckit-converge`: nothing unbuilt, so no task was added.

**Next**: nothing to build. The user decides the open points below.

## The user's uncommitted files (never stage, commit, revert, stash or reformat)

From `git status --porcelain` at the start, commit 1a3de99:

- `README.md`
- `backend/app/services/stt/whisper.py`
- `backend/tests/unit/services/test_whisper_stt.py`
- `frontend/package-lock.json`
- `run.sh`

## Baseline

At commit 1a3de99, with the user's changes in place:

| Check | Result |
|---|---|
| Backend `pytest` | 4958 passed, 52 deselected (benchmarks, live), 98.34% coverage, 3m13s |
| `ruff check .`, `black --check .` | clean |
| Frontend Vitest | 952 passed in 116 files, 54 s |
| ESLint | clean |
| Playwright | 368 passed, 5.8 min, 4 workers, with `/snap/bin/chromium` through a scratch config |
| `tsc -b` | 3 old errors: `EpisodeSettings.test.tsx:27`, `podcastsApi.ts:31` and `:273`, so `npm run build` fails |
| Prettier | not enforced: 222 files differ |

`git diff` of the user's five files has sha256 `362beb139e68...`; compare it after each stage.
`~/.open-language/app.db*` was last written on 23 Dec 19:28; it must stay so unless the user runs the app.

## Finished stages

1. **Spec**: passed on the third review round (3 serious and 8 minor findings, then 1 serious and 1 minor, all fixed). Commit `docs(012): one spec for guided speaking, review and redo`.

2. **Plan**: passed on the second review round (4 serious and 6 minor findings, then 6 minor, all fixed). Commit `docs(012): plan`.
3. **Tasks** and 4. **Consistency** (`/speckit-analyze`): both passed on the second round (5 serious from the task review, 1 critical and 4 high from the analysis, then small text points, all fixed). 159 tasks. Commit `docs(012): tasks`.

5. **Build**: phases 0 and 1 passed review with one minor finding each (e2e check of failed replies, in 2B; Claude folders in pytest, fixed).

Working method for the build: builders do not commit; the coordinator runs the gate, commits by path, has the
commit range reviewed, and commits the fixes. Task boxes are ticked by the coordinator.

## Testing rules from the user (24 Dec 2026; they replace earlier ones)

1. Run only the tests for what changed: new tests and existing tests of the modules and screens touched, and for
   shared code the tests of its users. This holds for each cycle, each part's gate and each review. The complete
   suites and linters run once, in Finish (T159). After later fixes, rerun what failed and what the fixes touch.
2. Anything that needs a live language model uses Claude through the app's `claude` provider, set in a scratch
   database: goals, checks, latency and the wireframe-checker's walkthroughs. Do not start or load Ollama. Ordinary
   tests fake the model. Keep runs few (they use the user's plan). Benchmarks can run with either provider. Label
   figures with provider and model. The `llama3.1:8b` targets are "not measured", also in `docs/architecture.md`.
   The app's default stays Ollama. Keep live speech use small.

## Decisions

Beyond `brief.md`, in the spec:

- Recording again keeps text typed before the heard text and replaces the rest (FR-004, FR-005). Known and accepted: changing one of two letters of heard text ("Sí") makes the rest count as typed.
- Redo in guided practice keeps the old exchange, dimmed, until the new attempt is accepted or continued.
- Redo waits while an attempt is being checked, missed, or its check failed. Something else is hidden during a redo.
- Unsent text set aside by Redo returns on Cancel and is dropped once the exchange is replaced.
- The moving bars replace the box while recording in role-play and podcasts too.
- "Reopening" means reloading the chat or returning to its address; Past Chats still does not resume a chat.
- A check that takes over 30 seconds counts as failed.

In the build:

- Podcast words that arrive at the hosts' turn wait in the box, also with review off, under "Your words are in the message box. You can send them on your next turn."
- Pass, End episode and End Chat stop the microphone at once. Pass and End drop unsent words only when the request succeeds.
- A stream that stops without its last frame counts as a lost connection, everywhere.
- The Send button reads "Send"; "Recording" is an accessible name only.
- After "Only your latest message can be redone." the redo stays open on the true latest message, now dimmed.

In the plan:

- The meaning check asks about each detail of the goal, and about the act only for questions and yes/no goals.
- Speech files move beside the configured database (default path unchanged), and pytest gets its own database: before, scratch runs could touch the user's audio and tests opened the user's database.
- The box stays usable while Something else is being prepared; sending then drops the swap.
- A cancelled check is ignored, not stopped. "Ask for..." goals get no check of the act.

## Open problems

- SC-004, SC-007, SC-008 and SC-010 on `llama3.1:8b` are not measured, by the user's instruction. Trials while planning suggest SC-010 would be missed on this machine (MX150): 6 to 7 s for a check against 5 s, 13 to 15 s for a reply and goal against 8 s. Propose the experimental label; the user decides.
- Speech recognition on this machine needs the user's uncommitted change to `whisper.py`: without it every transcription fails with a float16 error, on `master` too. With it, it works (tried 25 Dec).
- Seen in the wireframe check, not changed: at 360 px the box shows about 13 characters of the heard text; an open Summary covers Redo for the mouse; partner lines from Claude can show raw Markdown.
- `test_interactive_process.py::test_a_turn_past_its_deadline_kills_the_process` fails at times when the machine is busy, with or without this feature (10 of 15 on the old code under load). Not ours; rerun it alone.

## Notes for later parts

From 1B (frontend), done: 965 Vitest, 374 Playwright, `tsc -b` clean.

- If `fetch` itself fails, `streamChatMessage` and `streamChatOpen` reject instead of calling `onError`, and the chat stays locked (old fault). 2B or 3C must handle it (FR-025).
- A reply that fails part-way leaves its partial bubble in role-play, as before. Redo and guided practice must remove it.
- `MessageBubble` children: pass `undefined`, not an empty element, when there is nothing to show.
- T035 also deletes `src/hooks/chat/useChatInput.ts`; it holds the "microphone denied" check, which needs a unit test.
- `Chat.tsx` passes `conversation` as null while loading or if loading failed. T092 must decide the screen for that case.
- The ESLint 20-line rule covers only the files listed in `.eslintrc.json`: add the new folders (2B).
- Run Playwright with `PLAYWRIGHT_CHROMIUM_PATH=/snap/bin/chromium` (its own browser is not installed) and `--reporter=line`; the default writes `frontend/playwright-report/`, which git does not ignore.

From 1A (backend), done: one full run, 4971 passed, 1 failed (the timing test above), 98.39% coverage.

- Locks: `TurnLocks`, `HeldTurn` from `app.conversation_turns`; shared instance from `factory.get_turn_locks()`. Scene text: `resolve_scenario_context` in `app.services.scenario.context`.
- New speech writers read `get_settings().tts_cache_dir` when they write; add `phrase_speech.py` to `test_speech_cache_folder.py`.
- `docs/architecture.md` is out of date on the lock name (about line 862), the speech folder (98, 572) and the tests' database (1588): T156.

From 2A and 3A (backend), done: 711 affected tests pass.

- `GET /audio/tts/{id}` sends bytes and answers range requests, because Safari needs them.
- Tests that post to `/message` must put storage and correction storage on the same database.
- 4A: `insert_learner_message` and `withdraw_exchange` in `app/services/storage/exchanges.py` do not commit, for use in the guided join. `create_conversation` has 18 lines; `is_guided` makes it 20.

From 2B and 2C (frontend), done: 817 affected Vitest tests and 254 affected Playwright tests pass.

- `turns.send(turn, { onSaved, onRefused })`: `onRefused` does not say whether the server refused or the connection was lost. Redo needs that: `reportingLostMessage` in `src/services/connection.ts`.
- `withReturnedText` is ready, but `useMessageBox` does not expose it yet. Redo also needs to save and restore the box, and to raise `focusRequest`.
- `ComposerStrip` takes `onCancel`; `Composer` needs a prop for the redo strip, and a rule for when the misheard note applies too.
- `send` clears `isAwaitingRetry` before the server answers, so a refused message loses the "Try again…" placeholder.
- `Composer.isOff` covers the box and Send, not the microphone; guided practice needs that too.
- "The connection was lost." alone, for opening lines, podcast lines and broken replies, is wording the spec does not have.

From 3B (backend redo), done: 709 affected tests pass.

- The replacement, the restored pause and the new pause snapshot are one transaction (`alongside` in `replace_latest_exchange`, `restore_pause_before`). A crash can leave an orphan speech file, never served. An ordinary message and its pause snapshot are two commits.
- A message is stored before the answer begins, and a second send while a reply is on its way gets 409.
- Redo replies stream token by token; a reply that comes too late ends with `is_superseded`. After `user_message_saved` the old exchange is gone; an `error` after it leaves the new message without a reply.
- `/reply` (4A onwards) can use the lock-holding response, `relay_live_reply` and `persist_reply_to`. `/message` does not refuse guided conversations yet. `tests/support/leaving_client.py` acts as a client that leaves.
- On a 360 px phone the chat header cuts its text to "Spani..."; 4D must keep "Guided" visible.

From 4A (backend), done: the new module `app/guided_practice/`, resume and read.

- `join` is for an accepted attempt, `join_as_said` for Continue. Redo is already in the storage (`store_attempt`, `join`). `attempt` is null in an ended chat.
- `OncePerKey` needs one shared instance in `factory.py`, and its `make` must not return None for "thrown away".
- `input_source` must be validated in the attempts request: any other text would leave the attempt stuck.
- A provider timeout at 30 s usually loses its message; the attempt then shows the fixed sentence alone.
- Tests of guided routes override `get_db`, not only `get_storage`.

From 3C (redo screens), done: 780 affected Vitest and 220 affected Playwright tests pass.

- `RedoButton`, `ExchangeMotion` and the `redo` prop of `Composer` know nothing of role-play. `useRedo` takes `latest`, `replace` and `findOut`; it hides Cancel while sending, but guided practice keeps Cancel there. `canRedo` already has `isAttemptOpen`.
- One strip carries "Redoing your last message", the misheard note and Cancel.
- Redo shows only once the conversation is loaded and active.

From 4B (goals and replies), done: 706 affected tests pass.

- Goal prompt tried live on Claude (sonnet): 6 goals in three languages, all fit their scene, 2.8 to 6.8 s, no rewrite.
- `MeaningCheck.check(question)` returns None if accepted, or a `CheckResult`. Phase 6 replaces `get_meaning_check()` in the factory. `guided_check_timeout_seconds` is already in the settings.
- For phase 6: details sometimes include a preposition ("where: to Madrid"), and one held two things ("roasted potatoes and a glass of white wine"). A line in the goal prompt could fix both.
- For the goal benchmark: goals that share 60% of their telling words count as a repeat, a figure not yet measured. A capitalised German noun in a goal is not caught.
- For 7A: `replaces_message_id` reaches the storage already, but withdrawn speech files are not deleted yet, so no Redo in guided practice before that.

From 5A (hints, server), done.

- Hint prompt tried live on Claude (sonnet): 5 calls in three languages, 2.3 to 3.9 s, no rewrite.
- The start of the sentence is the first three words, never more than half the phrase. Key words with fewer than three letters ("Sì") are dropped. A phrase of two short sentences can give a start that crosses the full stop.
- Question words no longer make two goals count as a repeat; the 60% mark stays, for the goal benchmark to test.
- A guided opening that comes too late is not stored, and its stream ends with `is_superseded`: the screen must read the state then.

From 6B (meaning check): 40 of 40 right on the fixed set with Claude, see `measurements.md`. Not measured on `llama3.1:8b`.

From 4C and 4D (frontend), done: 978 affected Vitest and 112 affected Playwright tests pass.

- `useGuidedPractice` follows `next_step`; the pure screen is `src/services/guidedScreen.ts`. Hints and Something else go in `GoalCard`. `showJoined` in `guidedSession.ts` must remove `withdrawn_message_ids` for redo. There are no client calls yet for hints, continue, delete or check again.
- On a phone the chat header now wraps, so that "Guided" and "Chat" show at every level, also in role-play.
- Neither kind of chat starts before the conversation is loaded; a failed load offers Retry.
- Decided: `--color-success` in the light theme becomes `#15803d`, a little darker than the wireframe's green, so that small text passes 4.5 to 1.
- To settle in T153: `docs/design-system.md` wants uppercase section labels, and the wireframe shows sentence case.

Found in the live run of 4E (24 Dec): the background speech job writes through the request's closed database session, and each spoken line loses one connection. After about 15 lines every request answers 500 until a restart. `master` has the same fault. Fixed in `1faf106` for role-play and guided practice; podcasts, series memory, warming, corrections, summary, goals and hints were tested and do not leak. Seen in the code, not changed: a request holds its connection for the whole model call, so 15 slow calls at once would fill the pool.

Decided from 9A: the prompts stay as they are. SC-010 would be missed on Claude, but it is set for the local default, which is not measured; it goes to the user in the final report. The saved meaning-check results belong to an earlier version of `goal_act.py`, but no question put to the model changed for the 40 attempts, so the benchmark is not repeated.

Open, for the user: white text on the light theme's teal main button has a contrast of 3.74 to 1, below 4.5. This was so before 012 and holds for the whole app.

Found in the live sessions of T152 (25 Dec):

- In production mode (`./run.sh --prod`) reloading a chat gives a 404: `serve_built_frontend` has no fallback to `index.html`. Older than 012, but it broke FR-067. Fixed as part L; confirmed with a real build. The last review covers it.
- Known limit: the meaning check does not see the partner's line, so a goal that only makes sense with it can be refused although the answer is right (one of 30 checks). Not changed, because a new prompt would void the measured result.
- For the user: Past Chats shows UTC as if it were local time. Older than 012, not changed.
