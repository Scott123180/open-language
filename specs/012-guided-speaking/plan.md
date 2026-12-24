# Implementation Plan: Guided Speaking, Review and Redo

**Branch**: `012-guided-speaking` | **Date**: 2026-12-24 | **Spec**: [spec.md](spec.md)
**Input**: `specs/012-guided-speaking/spec.md` and the approved [wireframe](wireframe/index.html)

---

## Summary

Three parts, built in this order: **review** (speech waits in the message box), **redo** (replace the last
thing you said) and **guided practice** (the app says what you want to say, and you work out how).

The main decisions, each explained in [research.md](research.md):

1. **One message box for every screen** (R1). A pure frontend module applies the spec's join rules.
2. **Reviewed speech is marked as reviewed** (R2). It is never stored as low confidence, so corrections
   behave as FR-008 asks without being changed.
3. **A redo inserts first and deletes second, in one transaction** (R3 to R7). Message ids are then never
   reused, so old audio, an old Summary or an old session cannot come back. The live session already rebuilds
   when saved history changes.
4. **Guided practice is its own module** (R13). It owns goals, hints, attempts and checks. The partner is
   role-play's, unchanged, and never sees a goal or an attempt.
5. **An attempt lives outside the conversation until it joins** (data-model §5, §6). The server saves every
   step and tells the client what comes next. No lock is held while the model works. A result is saved only if
   it is still wanted, so reload, End Chat, Cancel and Redo work at any moment.
6. **The check asks about each detail of the goal** (R9). A goal is stored with two or three details from its
   own text, so the missing part can always be named and marked. When the goal is a question, or a yes or no,
   it asks about that too. Doubt means accepted.
7. **Code checks what the model writes** (R11, R12), with one rewrite and then a plain Retry.

**Main risk**: the local model. In experiments the check accepted 19 of 20 good attempts and caught 17 of 20
bad ones, but on the set it was tuned on. It took 7.0 s at the 90th percentile, against a target of 5 s. A
reply and the next goal took about 13 s, against 8 s. **SC-010 will probably be missed on this hardware**
(R14).

---

## Technical Context

**Language/Version**: Python ≥ 3.11 (`backend/.venv` runs 3.14); TypeScript 5.4, React 18.3

**Primary Dependencies**: FastAPI, SQLAlchemy 2, the existing Ollama and Claude Code providers, Piper,
faster-whisper. **No new packages.**

**Storage**: SQLite. Four new tables and two new columns, all additive ([data-model.md](data-model.md)).

**Testing**: pytest (unit, contract, integration, `benchmark`), Vitest, Playwright

**Target Platform**: Linux desktop, local first. Claude is opt-in.

**Project Type**: web application

**Performance Goals**: SC-010 (check in 5 s, reply and next goal within 8 s more, both in 90% of cases)

**Constraints**: at 360 × 640 the goal and the message box both stay visible. `prompts/templates.py`, `run.sh`,
`README.md`, `whisper.py`, its test and `package-lock.json` are not changed.

**Scale/Scope**: one learner, one machine. Six existing screens change, and guided practice adds a mode to Chat.

No open points remain.

---

## Constitution Check

| Principle | Before design | After design |
|---|---|---|
| I. Clean Code, functions ≤ 20 lines | Pass | Pass. Long functions that are touched get split (below) |
| II. SOLID | Pass | Pass. Guided services take a storage ABC and `StructuredLLMProvider`. Small additions to two existing ABCs |
| III. TDD, 90% coverage | Pass | Pass. Tests first in every phase, and no skips |
| IV. Simple UI, one main action | Pass | Pass. Start Chat, Send, Try again or Retry is the only filled button of its moment, as in the wireframe |
| V. Compartmentalisation | Pass | Pass. `app.guided_practice` exports `router`, and a boundary test guards it. Podcasts and guided practice never import each other |
| VI. Provider independence | Pass | Pass. Goals, hints and checks use the chosen provider through the factory. No fallback |

---

## Requirements to design

| Requirements | Design | Where |
|---|---|---|
| FR-001 to FR-005, FR-007, FR-010 | Pure message box, `useMessageBox` hook, shared `Composer` | ui-state §1, R1 |
| FR-006 | Note while the heard text is of low confidence | ui-state §1 |
| FR-008 | `is_reviewed` on the message request | api §3, R2 |
| FR-009 | `review_before_sending` column, settings API, switch | api §1, data-model §1 |
| FR-011, FR-012 | The same composer in all three screens, with recording bars | ui-state §1, §5 |
| FR-013, FR-014 | `canRedo`, one pure function | ui-state §3 |
| FR-015 to FR-018 | Redo state that saves the box text and puts it back on Cancel. The rest comes from the current server state | ui-state §3 |
| FR-019, FR-020, FR-024, FR-025, FR-026 | `replaces_message_id` and `replace_latest_exchange` | api §3, R3, R7 |
| FR-021, FR-023 | Session rebuild from saved history. Withdrawn goals are left out of prompts | R6, data-model §4 |
| FR-022 | Ids never reused, and the open Summary is cleared and asked for again | R5 |
| FR-027 | `correction_pause_before` | R15 |
| FR-028 | Player source cleared when the exchange is replaced | ui-state §3, R4 |
| FR-029 to FR-032 | Home card, `is_guided`, header, Past Chats tag | ui-state §7, api §2 |
| FR-033, FR-034, FR-039, FR-040, FR-041 | Goal card and screen states | ui-state §4 |
| FR-035 to FR-038 | Goal prompt with the natural end, code rules, level sizes, and the level stored with each goal | R11, data-model §4 |
| FR-042, FR-044, FR-051, FR-063 | Retry through the same endpoints. Nothing is lost on failure | api §4, ui-state §4 |
| FR-043 | Swap | api §4 |
| FR-045 | Provider from the factory, languages from the conversation, tests run for each language | R9, R11 |
| FR-046 to FR-049 | Hints made in one call and opened one at a time | R12, api §4 |
| FR-050 | Speech endpoint through `SpeechForLanguage`. Listen left out when the voice is missing | api §4 |
| FR-052, FR-053 | `checking` state and the dashed attempt | ui-state §4 |
| FR-054, FR-057, FR-060, FR-061 | Check by detail, feedback built in code | R9, api §5 |
| FR-055, FR-056, FR-058 | Join, then `/reply`, then `/goal` | api §3, §4, R13 |
| FR-059, FR-062 | Try again, Retry, or a new attempt that replaces the old one | data-model §5, R10 |
| FR-064, FR-065 | `answered_goal`, and a redo attempt that joins only while it is still wanted | data-model §4, §5, §6 |
| FR-066, FR-067 | `next_step`, `resume`, conditional writes, and the table of every state | data-model §5, §6, R7, R8 |
| FR-068, FR-069 | Goals saved with outcomes. Attempts are not messages, so the Summary and Past Chats never see them | data-model §4, §5 |
| FR-070 | `/reply` never plans corrections | api §3 |
| FR-071 to FR-073 | Motion classes, one reduced-motion rule, one live region, focus table | ui-state §5, §6, R16 |

| Criteria | Proved by |
|---|---|
| SC-001, SC-002, SC-005, SC-006, SC-011 | Integration and Playwright tests (quickstart §2) |
| SC-004, SC-007, SC-008, SC-010 | Benchmarks (quickstart §3), run with Claude for now. On `llama3.1:8b` they are open |
| SC-003, SC-012, SC-013 | Hand checks (quickstart §4) |
| SC-009 | Needs a learner (quickstart §4). The goal benchmark gives a stand-in: words in the Beginner phrases |

---

## Project Structure

### Documentation

```text
specs/012-guided-speaking/
├── plan.md  research.md  data-model.md  quickstart.md
├── contracts/api.md          # HTTP, SSE, feedback wording, Python interfaces
├── contracts/ui-state.md     # message box, redo, guided screens, motion, focus
├── tasks.md
└── measurements.md           # made during the build: figures, hand checks, wireframe check
```

### Backend

```text
backend/app/
├── guided_practice/                 # NEW
│   ├── __init__.py                  # exports router
│   ├── models.py  schemas.py  routes.py  prompts.py
│   └── services/
│       ├── storage.py  sqlite_storage.py   # GuidedStorage and its one transaction, join()
│       ├── state.py                 # next_step from saved rows, pure
│       ├── practice.py              # the state machine: goal, swap, hint, attempt, continue
│       ├── goal_writer.py  goal_rules.py    # model call; pure checks
│       ├── hint_writer.py
│       ├── meaning_check.py  goal_act.py    # the questions; the goal's act, pure
│       ├── once_per_key.py          # the same goal is made once
│       ├── feedback.py              # wording and marks, pure
│       └── phrase_speech.py         # WAV named by a hash of voice and phrase
├── conversation_turns/
│   ├── turn_locks.py                # MOVED from podcasts/services/episode_lock.py
│   ├── learner.py  relay.py  speech.py  corrections.py   # is_reviewed, live relay, clean-up, snapshot
├── corrections/                     # correction_pause_before, two storage methods
├── services/storage/                # exchanges.py NEW; replace_latest_exchange; two record fields
├── services/scenario/context.py     # NEW: scene description, moved out of chat.py for both users
├── services/llm/ollama.py, registry.py      # optional structured_temperature and request timeout
├── services/factory.py              # guided storage, check provider, shared locks, cache folder
├── routers/chat.py                  # redo, /reply
├── routers/audio.py                 # a redo that lands while a line is spoken
├── routers/conversations.py, settings.py
├── podcasts/routes.py               # imports the moved lock
├── flashcards/router.py, podcasts/host_routes.py   # only the cache folder
└── config.py, database.py, main.py
backend/tests/conftest.py             # NEW: a temporary database for every test run
```

`app.guided_practice` is guarded like podcasts in `test_module_boundaries.py`. Its models are registered in
`database.py`, `tests/support/scratch_database.py` and `tests/integration/conftest.py`, and it joins the
whole-file list in `test_function_length.py`.

### Frontend

```text
frontend/src/
├── services/messageBox.ts           # NEW, pure
├── services/guidedApi.ts  guidedScreen.ts  redo.ts  motion.ts    # NEW. The last three are pure
├── services/api.ts                  # message options object, server's own error text, new fields
├── hooks/chat/                      # NEW: useMessageBox, useTranscript, useRoleplayTurns, useRedo
├── hooks/guided/                    # NEW: useGuidedPractice, useGuidedRedo
├── hooks/useReviewSetting.ts        # NEW
├── components/chat/                 # NEW: RoleplayChat, ChatHeader, ChatTranscript, Composer, RecordingBars,
│                                    #      ComposerStrip, RedoButton, ExchangeMotion
├── components/guided/               # NEW: GuidedChat, GoalCard, GoalText, GoalHints, GoalFeedback,
│                                    #      AttemptBubble, GotItAcross
├── components/home/  history/       # NEW: parts of the split pages
├── components/shared/LiveRegion.tsx # NEW
├── components/scenario/             # ScenarioCard split; StartChoices shared with custom scenarios
├── components/podcasts/LearnerComposer.tsx   # uses Composer; ComposerBar and useLearnerInput deleted
├── components/settings/ReviewSwitch.tsx, SettingsForm.tsx, PracticeFields.tsx   # NEW
├── pages/Chat.tsx                   # loads the conversation, then RoleplayChat or GuidedChat
├── pages/Home.tsx  History.tsx  Settings.tsx
└── index.css                        # motion classes, reduced-motion rule
frontend/playwright.config.ts        # PLAYWRIGHT_CHROMIUM_PATH
```

---

## Functions over 20 lines that are touched

| Function | Plan |
|---|---|
| `routers/conversations.py` `create_conversation` (33) | Split into resolving the scenario and saving |
| `services/storage/sqlite.py` `create_conversation` (23), `save_message` (22) | Shortened with a shared row builder in `exchanges.py` |
| `pages/Chat.tsx` `Chat` (about 480) | Split into the hooks and components above, first as a refactor with today's tests green |
| `pages/Home.tsx` `Home`, `ScenarioCard` | Split into header, scenario section and custom section |
| `pages/History.tsx` `History` | Row and transcript become components |
| `pages/Settings.tsx` `Settings` (44) | The form and its practice fields become components |
| `services/api.ts` `streamChatMessage` (35) | Takes an options object and handlers |

Long functions in those files that are not touched stay as they are: `get_or_create_learning_result`,
`save_vocabulary_item`, and `readSseStream` (32), which is only exported. In `flashcards/router.py` only the cache
folder function changes. `MessageBubble` and `RecordButton` are also not touched: Redo and "Got it across" go
in as children, and the dashed attempt is a new component.

---

## Build order

Each phase starts with failing tests and ends with the tests of what it changed green. Every suite runs once, in
phase 9 (the user's instruction).

| Phase | Contents | Story |
|---|---|---|
| 0. Setup | The three `tsc -b` errors, `PLAYWRIGHT_CHROMIUM_PATH`, frozen `schema_011.sql`, a temporary database for every test run | |
| 1. Foundations | Speech cache beside the database, shared turn locks, split `Chat.tsx`, stable message keys, reduced-motion rule. No visible change | |
| 2. Review | Message box, composer in chat and podcasts, bars, `is_reviewed`, setting | US1 |
| 3. Redo | Exchange replacement, audio clean-up, pause snapshot, `/message` redo, redo screen, Summary revision | US2 |
| 4. Guided goals | Module, `is_guided`, Home, goal writing, `/reply`, goal card, reopening. Every attempt is accepted | US3 |
| 5. Hints | Hint writing, three steps, Listen | US4 |
| 6. Meaning check | Fixed evaluation set first, then check, feedback, marks, Try again, Continue, Retry | US5 |
| 7. Guided redo | Answered goal returns, redo attempts, Cancel | US6 |
| 8. Something else | Swap | US7 |
| 9. Finish | Benchmarks and reports, accessibility, wireframe check, `docs/architecture.md`, `docs/design-system.md` | |

Phases 5, 6, 7 and 8 are built in this order, one after another. They change the same files, and each uses what the
one before added: hints are shown during a check, a guided redo is checked, and a redo hides Something else.

In phase 4 the attempt endpoint already has its final shape. Only the check behind it is a stand-in that
accepts everything, so later phases do not change the contract.

---

## Risks

| Risk | Answer |
|---|---|
| SC-010 is missed on this hardware (R14) | Replies stream, waiting states are clear, figures are reported. The user decides on the experimental label |
| The check does worse on attempts it was not tuned on | Fixed new set before any tuning. Doubt means accepted, and Continue always works |
| Goals that are odd for the scene | Something else, and a review of 50 goals |
| A test or hand check touches the learner's own data | Temporary database and cache for every test run, done first. The cache follows the configured database |
| Splitting `Chat.tsx` breaks role-play | Done first, as a refactor, with today's tests unchanged |
| A cancelled check runs on for a few seconds and slows the next call (R10) | It ends within 30 s at most, and its result is ignored. The wait is shown |

---

## Complexity Tracking

No violation needs a justification.

| Point worth knowing | Why | Simpler choice, and why not |
|---|---|---|
| Two storages write `messages` | An attempt must join in one transaction | Two commits: a crash between them would leave a message and a pending attempt for the same words |
| A client asks every second when it reopens a chat during a check | A check runs on after a reload | A push channel, for a case that lasts a few seconds |
| Conditional writes instead of one lock | Cancel and reload must never wait for the model | A lock: it blocked the learner behind a dead call, and let an abandoned redo go through |
