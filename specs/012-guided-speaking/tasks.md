# Tasks: Guided Speaking, Review and Redo

**Input**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/api.md](contracts/api.md), [contracts/ui-state.md](contracts/ui-state.md), [quickstart.md](quickstart.md),
and the approved [wireframe](wireframe/index.html)

**Format**: `- [ ] ID [P] [Story] What, where (requirements; wireframe checks)`

- **[P]**: may run at the same time as the other [P] tasks of its group. Their files do not overlap.
- Paths starting with `app/` and `tests/` are under `backend/`. Paths starting with `src/` and `e2e/` are under
  `frontend/`.
- Check IDs such as G8.1 are rows of the traceability table in spec.md. `.M` is that screen's motion.

**Rules for every phase**

1. Write the tests of a group first and watch them fail. Then write the code. A pure move of existing code is the
   only exception: its tests are today's tests, and they stay green.
2. Functions have at most 20 lines, also in the frontend. No new packages.
3. Never change, stage or reformat `README.md`, `run.sh`, `app/services/stt/whisper.py`,
   `tests/unit/services/test_whisper_stt.py` or `package-lock.json`. Never edit `spec.md` or the wireframe. Never
   commit `backend/static`.
4. Never read or write the learner's own files in `~/.open-language`. pytest gets a temporary database and speech
   folder from `tests/conftest.py` (T001). For anything else that runs the backend, set `OPEN_LANGUAGE_DB_PATH` to
   a scratch file. Speech then goes beside it, but only once part 1A is built: do not run the app before that.
5. User-facing text is copied exactly from spec.md, api §3 to §5 and ui-state §1 to §7.
6. Run Prettier and Black only on files you changed.

7. **Live model** (the user's instruction, 24 Dec 2026): anything that needs a real language model uses Claude
   through the app's `claude` provider, chosen in the scratch database. Do not start or load Ollama. Ordinary tests
   fake the model. Calls draw on the user's plan, so do not repeat a run without a reason. The app's default stays
   Ollama, and feature code stays provider-independent. Benchmarks take `OPEN_LANGUAGE_BENCH_PROVIDER`
   (`claude` or `ollama`, default `claude`) and `OPEN_LANGUAGE_BENCH_MODEL` (default: that provider's default
   model), and every figure is labelled with provider, model and effort.

**The phase gate** (the user's instruction, 24 Dec 2026) runs only what the part changed, with no failure and no
skipped test: the new tests, and the existing tests that cover the modules and screens touched. For shared code, add
the tests of the features that use it. "The backend call" is the first line below.

```bash
cd backend && .venv/bin/pytest -q --no-cov <affected tests> && .venv/bin/ruff check <changed files> && .venv/bin/black --check <changed files>
cd frontend && npx vitest run <affected tests> && npm run lint && npx tsc -b
cd frontend && PLAYWRIGHT_CHROMIUM_PATH=/snap/bin/chromium npx playwright test <affected files> --workers=4 --reporter=line
```

The complete suites, coverage and linters run once, in T159, because the constitution requires them before a merge.

Phases are split into parts where one agent would otherwise have too much. The title of each part says what it
holds. A backend-only part ends with the first call of the gate, any other part with all three. So role-play and
podcasts work after every part.

---

## Phase 0: Setup

- [x] T001 Before anything else runs: write `tests/conftest.py`, which sets `OPEN_LANGUAGE_DB_PATH` to a file in a new temporary folder before any `app` import. Today the app's start-up in the integration tests opens the learner's real database. Prove it in `tests/unit/test_test_isolation.py`: the engine's database is not under `~/.open-language`
- [x] T002 [P] Fix the three `tsc -b` errors: delete one of the two `SeriesSettingName` types in `src/services/podcastsApi.ts` (keep a single exported definition that both uses accept), and add `reset` to the form mock in `src/components/podcasts/EpisodeSettings.test.tsx`
- [x] T003 [P] Add the opt-in `PLAYWRIGHT_CHROMIUM_PATH` to `playwright.config.ts`: when set, `launchOptions.executablePath` of the chromium project; when unset, the config is exactly as today (research R17)
- [x] T004 [P] Freeze the schema before this feature as `tests/fixtures/schema_011.sql`, the output of `init_db()` on a scratch database, with a header comment like `schema_010.sql`
- [x] T005 Run the phase gate with `PLAYWRIGHT_CHROMIUM_PATH=/snap/bin/chromium`, and `npx vite build --outDir` to a scratch folder. Files: none changed

---

## Phase 1: Foundations (no visible change)

### Part 1A: backend

- [x] T006 Tests first for the speech folder in `tests/unit/test_config.py`, `tests/unit/services/test_factory.py` and `tests/integration/test_speech_cache_folder.py`: `Settings.tts_cache_dir` is `tts_cache` beside `db_path`, and with no setting exactly `~/.open-language/tts_cache`; with a scratch database, background speech, `GET /audio/tts/{id}`, a flashcard word, a host's voice sample and episode parts all write beside it. Change `isolated_tts_cache` in `tests/integration/conftest.py` to replace that one property, so it also covers later writers
- [x] T007 Add `tts_cache_dir` to `app/config.py` and use it in `app/conversation_turns/speech.py`, `app/routers/audio.py`, `app/flashcards/router.py`, `app/podcasts/host_routes.py` and `app/services/factory.py` (replacing the constant `TTS_CACHE_DIR`). Paths already stored in rows still play (research R4)
- [x] T008 [P] Make the 011 check in `tests/unit/test_database.py` independent of position: `test_the_five_columns_are_additive` asserts that its five columns are in `_ADDITIVE_COLUMNS`, in their order, not that they are the last five
- [x] T009 [P] Test first: `tests/unit/conversation_turns/test_turn_locks.py`, moved from `tests/unit/podcasts/test_episode_lock.py` with the new names; update the names in `tests/unit/conversation_turns/test_public_surface.py`, `tests/unit/services/test_factory.py`, `tests/integration/conversation_summary/test_summary_isolation.py` and `tests/integration/podcasts/test_episode_lines.py`
- [x] T010 [P] Test first: `tests/unit/services/test_scenario_context.py`, the scene of a built-in, a custom and an unknown scenario, as `_resolve_scenario_context` gives today
- [x] T011 Move `EpisodeLocks` and `HeldEpisode` from `app/podcasts/services/episode_lock.py` to `app/conversation_turns/turn_locks.py` as `TurnLocks` and `HeldTurn`, export them, and rename the factory function to `get_turn_locks`. Update `app/podcasts/routes.py` and `app/services/factory.py`. Delete the old file
- [x] T012 Move `_resolve_scenario_context` from `app/routers/chat.py` to `app/services/scenario/context.py` and use it there

### Part 1B: frontend

- [x] T013 [P] Tests first, as new cases in `src/pages/Chat.test.tsx`: learning-tool results belong to their message when the list changes, not to its position; after a reply fails, no empty partner bubble stays. The existing tests stay untouched
- [x] T014 [P] Test first: `src/services/motion.test.ts` for `prefersReducedMotion()`, also where `matchMedia` does not exist (FR-072)
- [x] T015 Split `src/pages/Chat.tsx` with no change in behaviour except the two cases above: `src/components/chat/ChatHeader.tsx`, `ChatTranscript.tsx`, `ChatFooter.tsx`, `src/components/chat/RoleplayChat.tsx`, `src/hooks/chat/useTranscript.ts` and `useRoleplayTurns.ts`. Give each entry a stable `key` (ui-state §2). The page itself only loads the conversation and chooses the screen
- [x] T016 Run the second and third calls of the phase gate, with every existing test in `src/pages/Chat.test.tsx` and `e2e/` unchanged. Only then go on. Files: none changed
- [x] T017 Test first in `src/services/api.test.ts`, then change `streamChatMessage` in `src/services/api.ts` to an options object with handlers, and make it and `streamChatOpen` report the server's `detail`. `readSseStream` does not change. In `src/pages/Chat.test.tsx` change only the three mock adapters (near lines 123, 449 and 635) to the new signature, and no assertion
- [x] T018 Add `src/services/motion.ts`, the global reduced-motion rule in `src/index.css`, and use the helper for scrolling in `src/components/chat/ChatTranscript.tsx` and `src/components/podcasts/EpisodeTranscript.tsx` (FR-072)
- [x] T019 Test in `e2e/reduced-motion.spec.ts` (Playwright `reducedMotion: 'reduce'`): no running animation on Chat while recording or loading (FR-072)
- [x] T020 Run the phase gate. Every assertion that existed before passes unchanged, except the 011 column check above. Files: none changed

**Checkpoint**: nothing looks different, except that a failed reply leaves no empty bubble.

---

## Phase 2: User Story 1, review before sending (P1)

**Goal**: heard words wait in the message box until the learner sends them, in role-play and podcasts.
**Independent test**: record in a role-play and in an episode; nothing is sent until Send. With review off, speech is sent on Stop.

### Part 2A: backend

- [x] T021 [P] [US1] Test first: `tests/integration/test_review_upgrade.py`: `tests/fixtures/schema_011.sql` with a settings row and a conversation opens with `review_before_sending` on and every value kept (FR-009)
- [x] T022 [P] [US1] Tests first in `tests/integration/routers/test_settings.py` and `tests/contract/service_interfaces/test_storage_provider.py`: the setting is on by default, `false` is saved and survives a new session, leaving it out keeps it; and in `tests/unit/test_database.py`: the new column with its default, on a fresh and on an old database (FR-009; S1.1)
- [x] T023 [P] [US1] Tests first in `tests/unit/conversation_turns/test_learner.py`: `is_reviewed` stores `is_low_confidence` as false and keeps the confidence; without it, today's rule (FR-008)
- [x] T024 [P] [US1] Tests first in `tests/integration/corrections/test_chat_correction_modes.py` and `tests/integration/podcasts/test_reviewed_messages.py`: at confidence 0.31, reviewed text gets corrections in Gentle and Strict and no repeat request; unreviewed speech behaves as today (FR-008, FR-011)
- [x] T025 [US1] Add `review_before_sending BOOLEAN NOT NULL DEFAULT 1` to `app/models/app_settings.py` and `_ADDITIVE_COLUMNS` in `app/database.py`, and the field to `app/services/storage/base.py`, `sqlite.py` and `app/routers/settings.py` (FR-009)
- [x] T026 [US1] Add `is_reviewed` (default false) to `LearnerMessageRequest` in `app/conversation_turns/learner.py` (FR-008)
- [x] T027 [US1] Run the backend call of the phase gate. Files: none changed

### Part 2B: frontend

- [x] T028 [P] [US1] Tests first: `src/services/messageBox.test.ts`: all eight rows of the FR-005 table, typed letter by letter and pasted; typing "queso" over text that starts with "q"; a second recording; `withReturnedText`; `withoutAppText`; `heard` cleared with the join (FR-004, FR-005, FR-010; R1.3, G6.4)
- [x] T029 [P] [US1] Tests first: `src/hooks/chat/useMessageBox.test.tsx`: review on and off, focus and announcement on arrival, low-confidence note comes and goes, nothing heard and failed transcription leave the box alone, a refused send keeps the text, and with review off the heard words go into the box if sending fails, and typed "Hola," stays in the box when the heard words are sent, and after they are saved (FR-001 to FR-003, FR-006, FR-007, FR-010)
- [x] T030 [P] [US1] Tests first: `src/components/chat/Composer.test.tsx`, `ComposerStrip.test.tsx` and `RecordingBars.test.tsx`: red Stop, bars instead of the box, Enter sends, note, strip with and without Cancel, accessible names (FR-002, FR-006, FR-012; G5.2)
- [x] T031 [P] [US1] Tests first: `src/hooks/useReviewSetting.test.tsx` (on, off, and on when the setting cannot be read) and `src/components/shared/LiveRegion.test.tsx` (polite, and the same text twice is announced twice) (FR-003, FR-009, FR-073)
- [x] T032 [P] [US1] Tests first: `src/components/settings/ReviewSwitch.test.tsx` and `useSettingsForm.test.ts`: `role="switch"`, exact label and text, saved with the form (FR-009; S1.1)
- [x] T033 [US1] Write `src/services/messageBox.ts` (ui-state §1) (FR-004, FR-005, FR-010)
- [x] T034 [US1] Write `src/hooks/chat/useMessageBox.ts`, `src/hooks/useReviewSetting.ts`, `src/components/shared/LiveRegion.tsx`, `src/components/chat/Composer.tsx`, `ComposerStrip.tsx` and `RecordingBars.tsx`, with `motion-wave` in `src/index.css`. If the setting cannot be read, review is on (FR-001 to FR-007, FR-012, FR-071; G5.M)
- [x] T035 [US1] Use them in `src/components/chat/RoleplayChat.tsx` and `src/components/podcasts/LearnerComposer.tsx`. Delete `src/components/chat/ChatFooter.tsx`, `src/components/podcasts/ComposerBar.tsx` and `src/hooks/podcasts/useLearnerInput.ts`. Passing or ending an episode drops waiting text (FR-011, FR-012)
- [x] T036 [US1] Add `is_reviewed` to `src/services/api.ts` and `podcastsApi.ts`, and the setting to `AppSettings` and `src/components/settings/useSettingsForm.ts`; add `src/components/settings/ReviewSwitch.tsx`. `Settings` in `src/pages/Settings.tsx` has 44 lines, so split it into `src/components/settings/SettingsForm.tsx` and `PracticeFields.tsx`, with its tests unchanged (FR-008, FR-009)
- [x] T037 [US1] Keep today's tests of unreviewed speech true: `e2e/fixtures.ts` gets `review_before_sending: true`; the three low-confidence tests in `e2e/corrective-feedback.spec.ts`, the confidence tests in `src/pages/Chat.test.tsx` and the voice test in `src/pages/PodcastEpisode.test.tsx` set it to `false` and keep every assertion (research R17)
- [x] T038 [US1] Run the phase gate. Files: none changed

### Part 2C: end-to-end

- [x] T039 [US1] Write `e2e/review-before-sending.spec.ts` for role-play: heard text and focus in the box, nothing sent before Send or Enter, editing, clearing, recording again, "Hola," kept, one more action than today (FR-001 to FR-005, SC-001, SC-002; G6.1, G6.2, G6.3, G6.4, R1.2, R1.3)
- [x] T040 [US1] Add to the same file: the low-confidence note, nothing heard, review off in one test per screen, and all of it once in a podcast (FR-006, FR-007, FR-010, FR-011, FR-012, SC-002; R1.1, R2.1, R2.2, S1.2, G5.2, G5.M)
- [x] T041 [P] [US1] Add to `e2e/settings.spec.ts`: the switch is on by default, is saved, and is off after a reload (FR-009; S1.1)
- [x] T042 [US1] Check Composer and ReviewSwitch by keyboard, in dark theme and at 360 by 640 in `e2e/review-before-sending.spec.ts` (FR-073, SC-013)
- [x] T043 [US1] Run the phase gate. Files: none changed

**Checkpoint**: story 1 works alone.

---

## Phase 3: User Story 2, redo (P1)

**Goal**: replace only the last thing said in a role-play, as if it was never said.
**Independent test**: three turns, redo the third. The first two are unchanged, and later replies do not know the withdrawn version.

### Part 3A: backend, storage, corrections and audio

- [x] T044 [P] [US2] Tests first in `tests/contract/service_interfaces/test_storage_provider.py` and `tests/unit/services/test_sqlite_storage.py`: `replace_latest_exchange` inserts before it deletes, ids only grow over ten redos, `NotLatestMessageError` and `ConversationEndedError` change nothing (also for a message of another chat), the fields of api §6, saved words stay, earlier messages stay; `set_tts_path` returns None for a missing message; `save_reply_to` returns None if its message is not the last (FR-019, FR-020, FR-024)
- [x] T045 [P] [US2] Tests first in `tests/contract/service_interfaces/test_correction_storage_provider.py`: `save_pause_before` and `get_pause_before`, gone with their message, None for an old message. Give the two test doubles the new abstract methods: `RecordingStorage` in `tests/unit/corrections/test_strategies.py` and `InMemoryPauseStorage` in `tests/unit/corrections/test_pause_tracker.py`. Check the new table in `tests/unit/test_database.py` (FR-027)
- [x] T046 [P] [US2] Tests first: `tests/unit/conversation_turns/test_speech.py` and `tests/integration/routers/test_audio_tts.py`: speech that ends after its message is gone leaves no file; `discard_speech` deletes only `<id>.wav` in `Settings.tts_cache_dir`, never the path stored in the row, so a copied database cannot delete the original audio; a redo that lands during `GET /audio/tts/{id}` gives 404, no file and no 500. Add `keep_speech` and `discard_speech` to the exact names in `tests/unit/conversation_turns/test_public_surface.py` (FR-019, FR-028)
- [x] T047 [US2] Write `app/services/storage/exchanges.py` and `replace_latest_exchange`, `save_reply_to` and the new `set_tts_path` in `app/services/storage/base.py` and `sqlite.py`, following the write order of data-model §5. Bring `create_conversation` and `save_message` under 20 lines (FR-019, FR-020)
- [x] T048 [US2] Add the table `correction_pause_before` and its two methods in `app/corrections/models.py`, `app/corrections/services/storage.py` and `app/corrections/services/sqlite_storage.py`, and write the snapshot in `app/conversation_turns/corrections.py` (FR-027)
- [x] T049 [US2] Add `keep_speech` and `discard_speech` to `app/conversation_turns/speech.py`, export both from `app/conversation_turns/__init__.py`, and use `keep_speech` in `app/routers/audio.py`, which answers with bytes (research R4) (FR-019)
- [x] T050 [US2] Run the backend call of the phase gate. Files: none changed

### Part 3B: backend, the redo itself

- [x] T051 [P] [US2] Tests first: `tests/integration/routers/test_chat_redo.py`: rows, notes, tool results and audio gone; reopening does not bring them back; redo of a redo; the 409s of api §3 for a redo and for a reply on its way (the guided one and those of `/reply` come in phase 4); a message of another chat is refused; an ended chat refuses redo but takes an ordinary message as today; a failure before `user_message_saved` changes nothing; a failed reply keeps the new message; two sends at once give one 409 (FR-019, FR-020, FR-023 to FR-026, FR-031, SC-005; R5.1, R5.2, R5.4, R5.5)
- [x] T052 [P] [US2] Tests first in `tests/integration/routers/test_chat_sessions.py`: with the Ollama and the Claude session kinds, the withdrawn text is in nothing sent afterwards, also when its reply had failed (FR-021, SC-004; R5.3)
- [x] T053 [P] [US2] Tests first in `tests/integration/corrections/test_strict_redo.py`: redo after one try, after two, and after a repeat request returns the pause to its state before (FR-027)
- [x] T054 [P] [US2] Test first in `tests/integration/conversation_summary/test_summary_after_redo.py`: the old Summary is not served, also one that was being written during the redo (FR-022)
- [x] T055 [US2] Add `relay_live_reply` to `app/conversation_turns/relay.py`, with tests first in `tests/unit/conversation_turns/test_relay.py`: tokens as they come, a failure part-way stores nothing, a superseded reply ends with the frame of api §3 (FR-026, FR-071)
- [x] T056 [US2] Add redo to `POST /chat/{id}/message` in `app/routers/chat.py`: request with `replaces_message_id`, turn lock, pause restored, live reply. Export `relay_live_reply` from `app/conversation_turns/__init__.py`, and in `tests/unit/conversation_turns/test_public_surface.py` add only that name and change the check that `ChatMessageRequest` is `LearnerMessageRequest`, since the redo request extends it (FR-019, FR-024 to FR-027)
- [x] T057 [US2] Run the backend call of the phase gate. Files: none changed

### Part 3C: frontend and end-to-end

- [x] T058 [P] [US2] Tests first: `src/services/redo.test.ts` for `canRedo`, one case for each line of FR-014, and true for an unanswered message (FR-013, FR-014, FR-026; R3.1, R3.2, R3.3)
- [x] T059 [P] [US2] Tests first: `src/hooks/chat/useRedo.test.tsx`: opening, Cancel restores the box and join, sending, refused send keeps all, "Only your latest message can be redone." loads the transcript, audio stops, set-aside text dropped after success; the text comes back through `withReturnedText` on an empty box, so recording replaces all of it; a lost connection in each row of ui-state §3 (FR-015 to FR-018, FR-025, FR-028; R4.2)
- [x] T060 [P] [US2] Tests first in `src/hooks/useConversationSummary.test.ts`: a new `revision` clears the old Summary at once and asks again; without one, today's behaviour (FR-022, FR-031)
- [x] T061 [P] [US2] Tests first: `src/components/chat/ExchangeMotion.test.tsx` and `RedoButton.test.tsx`: dimmed, folding, gone at the end of the fold and at once with reduced motion (FR-016, FR-019, FR-072)
- [x] T062 [US2] Write `src/services/redo.ts`, `src/hooks/chat/useRedo.ts`, `src/components/chat/RedoButton.tsx` and `ExchangeMotion.tsx`, and `motion-dim` and `motion-fold` in `src/index.css` (FR-013 to FR-018, FR-071; R4.M, R5.M)
- [x] T063 [US2] Connect redo in `src/components/chat/RoleplayChat.tsx`, `ChatTranscript.tsx`, `src/hooks/chat/useTranscript.ts` and `useRoleplayTurns.ts`: strip, focus, `leaving` entries, notes removed, retry state of Strict (FR-015 to FR-019, FR-025 to FR-028)
- [x] T064 [US2] Pass `revision` through `src/components/chat/SummaryBar.tsx`, `SummaryButton.tsx`, `SummaryPanel.tsx` and `src/hooks/useConversationSummary.ts` (FR-022)
- [x] T065 [US2] Write `e2e/redo.spec.ts`: offered only on the latest message and never while a reply arrives, while recording or in an ended chat; dimmed old exchange; Cancel; edit and record again; replaced exchange; reload; redo of a redo (FR-013 to FR-020, FR-023, FR-024; R3.1, R3.2, R3.3, R4.1, R4.2, R4.3, R5.1, R5.2, R5.4, R5.5)
- [x] T066 [US2] Add to `e2e/redo.spec.ts`: refused send, failed reply, Strict asking again, open Summary replaced, playback stopped, and no Redo in `e2e/podcast-episode.spec.ts` and Past Chats (FR-014, FR-022, FR-023, FR-025, FR-026, FR-028, SC-005)
- [x] T067 [US2] Motion and access in `e2e/redo.spec.ts` and `e2e/reduced-motion.spec.ts`: classes and durations, none with reduced motion, keyboard only, focus and announcements, dark theme, 360 by 640 (FR-071 to FR-073, SC-013; R4.M, R5.M)
- [x] T068 [US2] Run the phase gate. Files: none changed

**Checkpoint**: stories 1 and 2 are complete and could ship alone.

---

## Phase 4: User Story 3, guided goals (P1)

**Goal**: the partner speaks, then one goal says what the learner wants to say. Every attempt is accepted for now, and Redo is not yet offered here.
**Independent test**: five goals in a ready-made and in a custom scenario.

### Part 4A: backend, module and state

- [x] T069 [P] [US3] Tests first: `tests/contract/service_interfaces/test_guided_storage_provider.py`: goals with their level, one current goal, attempt overwritten, counters of data-model §5.1, `join`; and the write rules of data-model §5: the counter is the first statement, conditions are read fresh, `IntegrityError` means thrown away. With two sessions: a check result written after Cancel deleted its row is thrown away and raises no `StaleDataError`; a stale `current` goal is withdrawn when the next goal is saved, so a second opening line cannot block the chat (FR-053, FR-066, FR-068)
- [x] T070 [P] [US3] Tests first: `tests/unit/guided_practice/test_state.py`, every row of the `next_step` table of data-model §6, and a stale goal reads as no goal (FR-067)
- [x] T071 [P] [US3] Tests first: `tests/integration/guided_practice/test_guided_state_api.py`: `resume` and `GET` on a new, an opened and an ended guided chat, 404 for a role-play, the counters in the answer (FR-066, FR-067)
- [x] T072 [P] [US3] Tests first: `tests/unit/guided_practice/test_once_per_key.py`: a second caller waits and reads the result; after a failure it tries itself; other keys never wait
- [x] T073 [P] [US3] Tests first in `tests/unit/test_module_boundaries.py` (guard `app.guided_practice`, root exports `router`, podcasts and guided practice do not import each other) and `tests/unit/test_function_length.py` (add the package)
- [x] T074 [P] [US3] Tests first in `tests/integration/routers/test_conversations.py` and `tests/integration/test_review_upgrade.py`: `is_guided` on create, read and list; old conversations are not guided; and the new column and three tables in `tests/unit/test_database.py` (FR-029, FR-031, FR-032)
- [x] T075 [US3] Create `app/guided_practice/__init__.py`, `models.py` with `guided_goals`, `guided_attempts` and `guided_sessions` exactly as data-model §4 to §5.1, including the partial unique index. Register the models in `app/database.py`, `tests/support/scratch_database.py` and `tests/integration/conftest.py`
- [x] T076 [US3] Write `app/guided_practice/services/storage.py`, `sqlite_storage.py` and `once_per_key.py`; `join` uses `app/services/storage/exchanges.py` (FR-053, FR-066, FR-068)
- [x] T077 [US3] Write `app/guided_practice/services/state.py` (pure: saved rows to `next_step`), `app/guided_practice/schemas.py` with the whole `GuidedState` of api §4, `app/guided_practice/services/practice.py` with resume and read only, and `app/guided_practice/routes.py` with `POST …/resume` and `GET …`. Wire them in `app/services/factory.py` and `app/main.py` (FR-066, FR-067)
- [x] T078 [US3] Add `is_guided BOOLEAN NOT NULL DEFAULT 0` to `app/models/conversation.py`, `app/database.py`, `app/services/storage/base.py`, `sqlite.py` and `app/routers/conversations.py`, and split `create_conversation` there (FR-029, FR-032)
- [x] T079 [US3] Run the backend call of the phase gate. Files: none changed

### Part 4B: backend, goals and replies

- [x] T080 [P] [US3] Tests first: `tests/unit/guided_practice/test_goal_rules.py`: each rule of research R11, with "Say that you want water", overlapping details, a yes-only goal, a quoted practice-language phrase, a repeat, and more than 18 words at Beginner (FR-035 to FR-038; G1.4, G11.3)
- [x] T081 [P] [US3] Tests first: `tests/unit/guided_practice/test_goal_writer.py` with a scripted model: one rewrite, then failure; unreadable JSON; provider error; the prompt has the level, the last partner line and earlier goals, and never a withdrawn one; the prompt asks for a farewell with a detail, or a follow-on need, when the scene ends, and such a goal passes the rules; after a level change the current goal keeps its text and stored level and the next goal uses the new one; runs for every practice language (FR-021, FR-035, FR-038, FR-045; G11.2)
- [x] T082 [P] [US3] Tests first: `tests/integration/guided_practice/test_guided_goals_api.py`: `goal`, 404 for a role-play, 409 when ended, 503 with the provider's message, 502 for an unusable answer, and then Retry; two requests for one goal make one model call and one current goal; a goal whose line is no longer last is thrown away; End Chat while a goal is written (FR-033, FR-042, FR-045, FR-066, FR-067, SC-011; G13.1, G13.2)
- [x] T083 [P] [US3] Tests first: `tests/integration/guided_practice/test_guided_turns_api.py`: attempt accepted and joined, `/reply` answers what was said and never sees the goal, failed reply then Retry, superseded reply, no corrections in Strict, `/message` refused, `/reply` refused for a role-play and in each other case of api §3, attempt with an old `round` refused, a send that arrives after its Cancel or after `resume` is not stored, goals and attempts absent from the Summary's input; `/open` and `/reply` send the first token while the stub model still waits for a signal, so a batched one fails (FR-055, FR-056, FR-063, FR-068 to FR-070; G11.1)
- [x] T084 [US3] Write `app/guided_practice/prompts.py`, `app/guided_practice/services/goal_rules.py` and `app/guided_practice/services/goal_writer.py`, starting from the goal prompt described in research R11 (FR-035 to FR-038, FR-045)
- [x] T085 [US3] Extend `app/guided_practice/services/practice.py` and `app/guided_practice/routes.py` with `goal`, `attempts`, `continue` and `DELETE` (api §4). The check is a `MeaningCheck` interface whose stand-in accepts everything. The attempts request accepts only `voice` and `keyboard` as `input_source`: any other value would leave the attempt stuck. Wire the writer in `app/services/factory.py` (FR-033, FR-042, FR-055, FR-066, FR-067)
- [x] T086 [US3] Add `POST /chat/{id}/reply` to `app/routers/chat.py`, live delivery for `/open` in guided conversations, and the refusal of `/message` there (FR-056, FR-063, FR-070)
- [x] T087 [US3] Run the backend call of the phase gate. Files: none changed

### Part 4C: frontend, the guided screen

- [x] T088 [P] [US3] Tests first: `src/services/guidedApi.test.ts` and `src/services/guidedScreen.test.ts`, the screen as a pure function for the rows of ui-state §4 that this phase builds: Opening, Opening line arriving, Opening failed, the goal row, Goal wait, G13, G10, Reply wait, G11, Reply failed, State unknown and Ended. The rows for hints, check, redo and swap come with phases 5 to 8 (FR-040 to FR-042, FR-067)
- [x] T089 [P] [US3] Tests first: `src/hooks/guided/useGuidedPractice.test.tsx`: follows `next_step`, ignores an older answer, reads the state after a lost connection, loads the transcript first when a message is missing, `/reply` refused then retried, superseded reply, opening, reply and goal Retry, the provider's message after the fixed sentence for 503 and not for 502; the box empties on send and comes back if the attempt is refused or never arrived; with review off, typed "Hola," stays in the box when the heard words are sent; the four outcomes of a lost connection in data-model §6; a failed read, then Retry finds the attempt, pending or joined: the sent text leaves the box again, unless the learner has changed it since (FR-041, FR-042, FR-055, FR-063, FR-067)
- [x] T090 [P] [US3] Tests first: `src/components/guided/GoalCard.test.tsx`, `GotItAcross.test.tsx` and `GuidedChat.test.tsx`: goal, waiting and failure texts, opening failed with Retry, box and Send in each state, no suggested responses, Expression Helper present (FR-033, FR-041, FR-042, FR-055; G1.1, G13.1)
- [x] T091 [US3] Add `is_guided` to `src/services/api.ts`, and write `src/services/guidedApi.ts`, `src/services/guidedScreen.ts` and `src/hooks/guided/useGuidedPractice.ts` (FR-041, FR-042, FR-055, FR-063, FR-067)
- [x] T092 [US3] Write `src/components/guided/GuidedChat.tsx`, `GoalCard.tsx`, `GoalText.tsx` and `GotItAcross.tsx`, with `motion-rise` and `motion-tick` in `src/index.css`, and choose the screen in `src/pages/Chat.tsx`. No suggestions; Expression Helper, level, Summary and learning tools stay (FR-033, FR-034, FR-039, FR-040, FR-055, FR-069, FR-071; G1.5, G1.M, G10.M)
- [x] T093 [US3] Run the phase gate. Files: none changed

### Part 4D: frontend, Home, Past Chats and header

- [x] T094 [P] [US3] Tests first in `src/components/scenario/ScenarioCard.test.tsx`, `StartChoices.test.tsx` and `src/pages/Home.test.tsx`: both choices, only Start Chat filled, Refresh above the card, custom scenario, one press (FR-029 to FR-031, SC-006; H1.1, H1.2, H1.3, H1.4)
- [x] T095 [P] [US3] Tests first in `src/pages/History.test.tsx` and `src/components/chat/ChatHeader.test.tsx`: "Guided" (FR-032)
- [x] T096 [US3] Split `src/pages/Home.tsx` into `src/components/home/HomeHeader.tsx`, `ScenarioSection.tsx` and `CustomScenarioSection.tsx`, add `src/components/scenario/StartChoices.tsx`, and change `ScenarioCard.tsx` (FR-029 to FR-031)
- [x] T097 [US3] Split `src/pages/History.tsx` into `src/components/history/ConversationRow.tsx` with the Guided tag, and add it to `src/components/chat/ChatHeader.tsx` (FR-032)
- [x] T098 [P] [US3] Update `e2e/home.spec.ts`, `e2e/history.spec.ts` and `e2e/dark-mode.spec.ts` (FR-030, FR-032; H1.2, H1.4)
- [x] T099 [US3] Run the phase gate. Files: none changed

### Part 4E: end-to-end

- [x] T100 [US3] Add guided mocks to `e2e/fixtures.ts` and write `e2e/guided-practice.spec.ts`: one press to the first goal, custom scenario, card stays while the chat scrolls and while recording, no help, no suggestions, five goals, reply then next goal, no press needed (FR-029, FR-033, FR-034, FR-039, FR-055, SC-006; H1.1, H1.3, G1.1, G1.2, G1.3, G1.5, G5.1, G10.1, G10.2, G11.1, G11.2)
- [x] T101 [US3] Add to the same file: opening failed and Retry, goal not loaded, reply failed, reload at each step, End Chat, ended chat without a goal, "Got it across" after reopening (FR-042, FR-063, FR-066 to FR-068, SC-011; G13.1, G13.2)
- [x] T102 [US3] Motion and access in `e2e/guided-practice.spec.ts` and `e2e/reduced-motion.spec.ts`: rise after the line, tick, none with reduced motion, announcements, keyboard, dark theme, 360 by 640 (FR-034, FR-071 to FR-073, SC-013; G1.M, G10.M, G11.M)
- [x] T103 [US3] Try five goals with Claude in one scenario for each practice language, on a scratch database. Record the goals and any rewrite in `specs/012-guided-speaking/measurements.md` (SC-012)
- [x] T104 [US3] Run the phase gate. Files: none changed

**Checkpoint**: guided practice works from start to end without hints or feedback.

---

## Phase 5: User Story 4, hints (P2)

**Goal**: three hints, each a little more help. **Independent test**: ask for all three on one goal and hear the phrase.

### Part 5A: backend

- [x] T105 [P] [US4] Tests first: `tests/unit/guided_practice/test_hint_writer.py`: phrase, pairs, start cut from the phrase, pairs not in the phrase dropped, one rewrite, level rules, every practice language (FR-038, FR-045, FR-047 to FR-049)
- [x] T106 [P] [US4] Tests first: `tests/integration/guided_practice/test_hints_api.py`: only opened hints are returned, one model call for three presses, two presses at once, 503 keeps the goal, hints survive reopening, hints open during a check, hints use the level stored with the goal, 404 for an unknown goal, 409 for speech before the third, speech only after the third, 503 without the voice, and audio named by voice and phrase, inside `Settings.tts_cache_dir` (FR-046 to FR-051, FR-067, FR-068)
- [x] T107 [US4] Write `app/guided_practice/services/hint_writer.py` and `phrase_speech.py`, and extend `practice.py` beside them, `app/guided_practice/prompts.py`, `schemas.py`, `routes.py` and `app/services/factory.py` (FR-045 to FR-051)
- [x] T108 [US4] Run the backend call of the phase gate. Files: none changed

### Part 5B: frontend and end-to-end

- [x] T109 [P] [US4] Tests first: `src/components/guided/GoalHints.test.tsx`: three button texts, then none; earlier hints stay; "It could start:"; "One way to say it"; Listen only with a voice; nothing sends or copies the phrase (FR-046 to FR-050; G2.1, G2.2, G3.1, G3.2, G4.1, G4.3, G4.4)
- [x] T110 [P] [US4] Tests first in `src/services/guidedScreen.test.ts` and `src/hooks/guided/useGuidedPractice.test.tsx`: hint wait and failure, box on while a hint is made (FR-040, FR-041, FR-051; G2.3)
- [x] T111 [US4] Write `src/components/guided/GoalHints.tsx`, with `motion-open` in `src/index.css` and scrolling only inside the hints, and extend `src/components/guided/GoalCard.tsx`, `src/hooks/guided/useGuidedPractice.ts`, `src/services/guidedApi.ts` and `guidedScreen.ts` (FR-034, FR-046 to FR-051, FR-071; G2.M)
- [x] T112 [US4] Write `e2e/guided-hints.spec.ts`: the three steps, Listen, missing voice, failed hint, speaking and typing with hints open, reload keeps them, motion and none with reduced motion, focus and announcements, dark theme, and 360 by 640 with every hint open and both goal and box visible (FR-034, FR-040, FR-041, FR-046 to FR-051, FR-067, FR-071 to FR-073; G2.1, G2.2, G2.3, G2.M, G3.1, G3.2, G4.1, G4.2, G4.3, G4.4)
- [x] T113 [US4] Run the phase gate. Files: none changed

---

## Phase 6: User Story 5, checking the meaning (P2)

**Goal**: the learner sees whether the meaning came across. **Independent test**: a full attempt in other words, one with a slip, one with a part missing, one off topic, and a failed check.

### Part 6A: the fixed evaluation set, before any prompt work

- [x] T114 [US5] Collect at least 12 goals with their details from the goal writer with Claude, in every practice language, on a scratch database. Save them unchanged in `tests/integration/guided_practice/evaluation/attempts.toml`
- [x] T115 [US5] Add 40 attempts to the same file: 20 that express their goal (other words, grammar slips), 20 that do not, among them at least five with the right details and the wrong act and two in the native language. Mark which part is missing. None may come from research R9 (SC-008)
- [x] T116 [US5] Write `tests/unit/guided_practice/test_evaluation_set.py`: counts, kinds, goals that pass `goal_rules`, missing parts that exist in the goal. From here on the file is not changed to improve a score (SC-008)
- [x] T117 [US5] Run the backend call of the phase gate. Files: none changed

### Part 6B: backend

- [x] T118 [P] [US5] Tests first: `tests/unit/guided_practice/test_goal_act.py`: question, yes, no, and none for "Say that…", "Say that you do not…" and "Ask for…" (research R9) (FR-057)
- [x] T119 [P] [US5] Tests first: `tests/unit/guided_practice/test_meaning_check.py`: keys with only letters, digits and underscores, at most 64 characters and unique; missing key means yes; unreadable answer means failed; act prompt only for goals with an act; native attempt; every practice language (FR-045, FR-054, FR-060, FR-062; G8.4, G10.3)
- [x] T120 [P] [US5] Tests first: `tests/unit/guided_practice/test_feedback.py`: every row of api §5, a stored kind of null, no misheard sentence on a failed check, the provider's message after the fixed one, and the marks (FR-057, FR-060, FR-061; G8.1)
- [x] T121 [P] [US5] Tests first in `tests/unit/services/llm/test_registry.py`, `tests/unit/services/test_ollama_llm.py` and `test_factory.py`: `structured_temperature` and `ollama_request_timeout_seconds` unset send exactly today's requests; the check's provider has 0 and 30 seconds; corrections do not change (FR-045, FR-062)
- [x] T122 [P] [US5] Tests first: `tests/integration/guided_practice/test_attempts_api.py`, with a model stub that waits for a signal: each result; Continue after each; Retry with a new deadline; a new attempt replaces the old; a late result after the deadline, after End Chat and after Try again changes nothing; low confidence with and without review; reopening while it is checked, missed and failed, with the provider's message kept; Continue while checking and Retry when not failed change nothing; a restart (FR-052 to FR-062, FR-066, FR-067, SC-011; G7.3, G8.3)
- [x] T123 [US5] Write `app/guided_practice/services/goal_act.py`, `meaning_check.py` and `feedback.py`, starting from the prompt of research R9 (FR-054, FR-057, FR-060, FR-061)
- [x] T124 [US5] Add the two settings to `app/config.py`, `app/services/llm/ollama.py` and `registry.py`, and the check's provider to `app/services/factory.py` (FR-045, FR-062)
- [x] T125 [US5] Replace the stand-in in `app/guided_practice/services/practice.py`, `app/guided_practice/schemas.py` and `app/guided_practice/routes.py`, and add the Retry endpoint (FR-052 to FR-062)
- [x] T126 [US5] Write `tests/integration/guided_practice/test_meaning_check_benchmark.py` (`benchmark` marker, four groups of ten, results file outside the repository, totals): accepted, caught, right part named, seconds. Run it. If a target is missed, change the prompt at most three times and record every run in `specs/012-guided-speaking/measurements.md` (SC-008, SC-010)
- [x] T127 [US5] Run the backend call of the phase gate. Files: none changed

### Part 6C: frontend and end-to-end

- [x] T128 [P] [US5] Tests first: `src/components/guided/AttemptBubble.test.tsx`, `GoalFeedback.test.tsx` and `GoalText.test.tsx`: dashed attempt, marks at the given ranges, main button, no colour-only state (FR-052, FR-053, FR-057, FR-073; G7.2, G8.1, G8.2)
- [x] T129 [P] [US5] Tests first in `src/services/guidedScreen.test.ts` and `src/hooks/guided/useGuidedPractice.test.tsx`: check, decide and failed rows; polling when no check request runs; a poll that finds the attempt joined; Try again with typed and heard text waiting; Send off after Try again until the `DELETE` is answered, or the state was read; a new attempt without Try again; the text moves to the dashed attempt on send, and a late answer for a replaced attempt leaves the box alone; Hint usable and Something else disabled during a check; a lost connection while an attempt is checked (FR-040, FR-058, FR-059, FR-062, FR-067; G9.1, G9.2, G9.3)
- [x] T130 [US5] Write `src/components/guided/AttemptBubble.tsx` and `GoalFeedback.tsx`, with `motion-mark` in `src/index.css`, and extend `src/components/guided/GoalText.tsx`, `GoalCard.tsx`, `GuidedChat.tsx`, `src/hooks/guided/useGuidedPractice.ts`, `src/services/guidedApi.ts` and `guidedScreen.ts` (FR-040, FR-052 to FR-062, FR-071; G8.M)
- [x] T131 [US5] Write `e2e/guided-meaning-check.spec.ts`: checking, missed, nothing across, native, low confidence, Try again, Continue, failed check and Retry, new attempt, reload in each state (FR-052 to FR-062, FR-067, SC-011; G7.1, G7.2, G7.3, G8.1, G8.2, G8.3, G8.4, G9.1, G9.2, G9.3, G10.1, G10.3)
- [x] T132 [US5] Motion and access in the same file and `e2e/reduced-motion.spec.ts`: wavy underline, still visible without motion, focus on the main button, announcements, keyboard, dark theme, 360 by 640 (FR-071 to FR-073, SC-013; G8.M)
- [x] T133 [US5] Run the phase gate. Files: none changed

---

## Phase 7: User Story 6, redo in guided practice (P2)

**Goal**: redo the last answer with its own goal and hints. **Independent test**: meet a goal with two hints open, redo, cancel, redo again and send.

### Part 7A: backend

- [x] T134 [P] [US6] Tests first: `tests/integration/guided_practice/test_guided_redo_api.py`: `answered_goal` with its hints; the old exchange stays until the attempt joins; then exchange, notes, audio and newer goal go, and the next goal follows the new reply; withdrawn goals in no prompt; the same goal row is met again; redo of a message whose reply failed (FR-013, FR-019, FR-021, FR-064, FR-065; G11.4)
- [x] T135 [P] [US6] Tests first: `tests/integration/guided_practice/test_guided_state_table.py`: one test for each cell of both tables in data-model §6 except the swap cells (they come in phase 8), with a model stub that waits for a signal. Among them: reload during a redo check that then accepts leaves the old exchange; Redo and Cancel while the next goal is written; hint requests after a cancelled check; a Cancel and a `resume` that overtake their send; End Chat during each call (FR-040, FR-042, FR-062 to FR-067, SC-005, SC-011)
- [x] T136 [US6] Extend `app/guided_practice/services/practice.py`, `sqlite_storage.py`, `app/guided_practice/schemas.py` and `routes.py` for redo attempts, and delete withdrawn audio after the join (FR-019, FR-064, FR-065)
- [x] T137 [US6] Run the backend call of the phase gate. Files: none changed

### Part 7B: frontend and end-to-end

- [x] T138 [P] [US6] Tests first in `src/services/guidedScreen.test.ts`, `src/services/redo.test.ts` and `src/hooks/guided/useGuidedRedo.test.tsx`: answered goal shown, Cancel shows the current server state (goal being written, ready, failed; reply failed), a goal that arrives meanwhile is silent, Send off until Cancel is answered, a late answer for a cancelled attempt leaves the box alone, attempt joined just before Cancel (FR-014, FR-017, FR-064, FR-065)
- [x] T139 [US6] Write `src/hooks/guided/useGuidedRedo.ts` on top of `src/hooks/chat/useRedo.ts`, and extend `src/components/guided/GuidedChat.tsx`, `GoalCard.tsx` and `src/services/guidedScreen.ts` (FR-064, FR-065)
- [x] T140 [US6] Write `e2e/guided-redo.spec.ts`: the four scenarios of story 6, Cancel while checking, reload in each redo state, dimming and folding, Summary replaced, keyboard and announcements, dark theme, 360 by 640, reduced motion (FR-013 to FR-019, FR-022, FR-064, FR-065, FR-067, FR-071 to FR-073, SC-005; G11.4, R4.1, R4.2, R5.1)
- [x] T141 [US6] Run the phase gate. Files: none changed

---

## Phase 8: User Story 7, something else (P3)

**Goal**: a different goal for the same moment. **Independent test**: open a hint, swap, and see a new goal with closed hints.

- [x] T142 [P] [US7] Tests first: `tests/integration/guided_practice/test_swap_api.py`: a different goal for the same line with closed hints; swapped goals not repeated; failure keeps the goal and hints; refused while an attempt is pending; dropped if an attempt was sent meanwhile, also when Try again or Cancel removed that attempt before the swap's model call ended (`round` changed); two presses at once; every swap cell of data-model §6, also with an open redo and after a cancelled check (FR-035, FR-043, FR-044, FR-067; G12.1, G12.2, G12.3)
- [x] T143 [P] [US7] Tests first in `src/components/guided/GoalCard.test.tsx`, `src/services/guidedScreen.test.ts` and `src/hooks/guided/useGuidedPractice.test.tsx`: swap wait with the box and microphone on, an attempt sent then drops the swap, failure, disabled during a check, not shown during a redo (FR-040, FR-041, FR-043, FR-044, FR-064)
- [x] T144 [US7] Add the swap to `app/guided_practice/services/practice.py`, `sqlite_storage.py` and `app/guided_practice/routes.py` (FR-043, FR-044)
- [x] T145 [US7] Add it to `src/components/guided/GoalCard.tsx`, `src/services/guidedApi.ts`, `guidedScreen.ts` and `src/hooks/guided/useGuidedPractice.ts` (FR-041, FR-043, FR-044)
- [x] T146 [US7] Extend `e2e/guided-practice.spec.ts`: swap, failed swap, sending during a swap, reload during a swap, not offered in a redo, focus and announcements (FR-040, FR-043, FR-044, FR-064, FR-073; G12.1, G12.2, G12.3)
- [x] T147 [US7] Run the phase gate. Files: none changed

---

## Phase 9: Finish

### Part 9A: measurements (with Claude; able to run with Ollama later)

- [x] T148 Write and run `tests/integration/guided_practice/test_goal_benchmark.py`: ten groups of five goals over at least five scenarios and every practice language, two of them with partner lines that end the scene; a review sheet, rewrites, foreign words with `wordfreq`, words in the Beginner phrases (FR-035, SC-007, SC-009)
- [x] T149 Write and run `tests/integration/guided_practice/test_guided_turn_benchmark.py`: four groups of four turns, seconds for the reply and the next goal (SC-010)
- [x] T150 Write and run `tests/integration/guided_practice/test_redo_recall_benchmark.py`: ten groups of two redos in role-play, three later replies and a Summary each, searched for the withdrawn fact (SC-004; R5.3)
- [x] T151 Run the meaning-check benchmark again only if the check's prompt or code changed since T126, then read the 50 goals against SC-007. Write all figures, misses included, to `specs/012-guided-speaking/measurements.md`. List the `llama3.1:8b` quality and speed targets as not measured. The user decides on an experimental label (SC-004, SC-007, SC-008, SC-010)

### Part 9B: the whole app

- [x] T152 By hand on a scratch database: a five-goal session in every practice language, all with Claude (set `OPEN_LANGUAGE_CLAUDE_WORKDIR` and `OPEN_LANGUAGE_CLAUDE_LOG_DIR` to scratch folders too), and a timed redo. Record in `specs/012-guided-speaking/measurements.md`, and list SC-009 there as open: its real measure, the median attempt at Beginner, needs a learner (FR-045, SC-003, SC-009, SC-012)
- [x] T153 Manual accessibility check of Home, Chat, guided practice, Settings and a podcast: keyboard only, screen-reader names, contrast in both themes. Fix what fails, with a test in the matching `e2e/` file (FR-073)
- [x] T154 Write `e2e/guided-layout.spec.ts`: all guided and redo states at 360 by 640 and wide, both themes, no sideways scrolling, goal and box visible (FR-034, SC-013)
- [x] T155 Go through every row of the traceability table with the running app and list pass or fail in `specs/012-guided-speaking/measurements.md`, ready for the `wireframe-checker` agent (SC-013)
- [x] T156 [P] Update `docs/architecture.md`: the guided module, `next_step` and conditional writes, redo and message ids, reviewed speech, the new tables, the speech folder beside the database (and the closed open item about tests using the real database), and the measured figures, labelled with provider and model, under "Open items", where the `llama3.1:8b` targets are listed as not measured
- [x] T157 [P] Update `docs/design-system.md`: composer, goal card, motion classes and the reduced-motion rule
- [x] T158 [P] Write the text that `CLAUDE.md` would need (overview, the domain modules paragraph, Recent Changes) for the final report. Do not edit the file: it holds the user's instructions, so the user decides. Leave `README.md` alone, because it has the user's own changes; put the text it would need in the final report
- [ ] T159 Run every suite once: backend `pytest` with coverage, `ruff check .`, `black --check .`; `npm run test:coverage`, ESLint, `tsc -b`, a build to a scratch folder; all Playwright files with 4 workers. After fixes, rerun what failed and what the fixes touch. Then check that `git status` shows the user's five files unchanged by this feature

---

## Order

```text
0 ─▶ 1A, 1B ─▶ 2A ─▶ 2B ─▶ 2C ─▶ 3A ─▶ 3B ─▶ 3C ─▶ 4A ─▶ 4B ─▶ 4C ─▶ 4D ─▶ 4E
  ─▶ 5A ─▶ 5B ─▶ 6A ─▶ 6B ─▶ 6C ─▶ 7A ─▶ 7B ─▶ 8 ─▶ 9A ─▶ 9B
```

Phases 5, 6, 7 and 8 follow each other. They change the same files (`practice.py`, `routes.py`, `GoalCard.tsx`,
`guidedScreen.ts`, `useGuidedPractice.ts`), and each uses what the one before added.

**Parts that can run at the same time without touching the same files**

| Pair | Why |
|---|---|
| 1A and 1B | Backend and frontend |
| 2B with 3A, then 2C with 3B | Frontend and backend. 3A needs only 2A |
| 3C with 4A, then 4B | Frontend and backend. 4A needs only 3B |
| 5B and 6A | Frontend, and a data file with its test |

Two parts that run together share one working tree, so the gate runs once, after both.

Within a part, tests marked [P] can be written together, and the code follows in the listed order. For example,
in 3B the four test tasks at the top can go in parallel.

**First useful version**: phases 0 to 3. Review and redo then work in full, and guided practice follows.

---
## Coverage: requirements to tasks

Made by script from the references in the tasks above.

| Requirement | Tasks |
|---|---|
| FR-001 | T029, T034, T039 |
| FR-002 | T029, T030, T034, T039 |
| FR-003 | T029, T031, T034, T039 |
| FR-004 | T028, T033, T034, T039 |
| FR-005 | T028, T033, T034, T039 |
| FR-006 | T029, T030, T034, T040 |
| FR-007 | T029, T034, T040 |
| FR-008 | T023, T024, T026, T036 |
| FR-009 | T021, T022, T025, T031, T032, T036, T041 |
| FR-010 | T028, T029, T033, T040 |
| FR-011 | T024, T035, T040 |
| FR-012 | T030, T034, T035, T040 |
| FR-013 | T058, T062, T065, T134, T140 |
| FR-014 | T058, T062, T065, T066, T138, T140 |
| FR-015 | T059, T062, T063, T065, T140 |
| FR-016 | T059, T061, T062, T063, T065, T140 |
| FR-017 | T059, T062, T063, T065, T138, T140 |
| FR-018 | T059, T062, T063, T065, T140 |
| FR-019 | T044, T046, T047, T049, T051, T056, T061, T063, T065, T134, T136, T140 |
| FR-020 | T044, T047, T051, T065 |
| FR-021 | T052, T081, T134 |
| FR-022 | T054, T060, T064, T066, T140 |
| FR-023 | T051, T065, T066 |
| FR-024 | T044, T051, T056, T065 |
| FR-025 | T051, T056, T059, T063, T066 |
| FR-026 | T051, T055, T056, T058, T063, T066 |
| FR-027 | T045, T048, T053, T056, T063 |
| FR-028 | T046, T059, T063, T066 |
| FR-029 | T074, T078, T094, T096, T100 |
| FR-030 | T094, T096, T098 |
| FR-031 | T051, T060, T074, T094, T096 |
| FR-032 | T074, T078, T095, T097, T098 |
| FR-033 | T082, T085, T090, T092, T100 |
| FR-034 | T092, T100, T102, T111, T112, T154 |
| FR-035 | T080, T081, T084, T142, T148 |
| FR-036 | T080, T084 |
| FR-037 | T080, T084 |
| FR-038 | T080, T081, T084, T105 |
| FR-039 | T092, T100 |
| FR-040 | T088, T092, T110, T112, T129, T130, T135, T143, T146 |
| FR-041 | T088, T089, T090, T091, T110, T112, T143, T145 |
| FR-042 | T082, T085, T088, T089, T090, T091, T101, T135 |
| FR-043 | T142, T143, T144, T145, T146 |
| FR-044 | T142, T143, T144, T145, T146 |
| FR-045 | T081, T082, T084, T105, T107, T119, T121, T124, T152 |
| FR-046 | T106, T107, T109, T111, T112 |
| FR-047 | T105, T106, T107, T109, T111, T112 |
| FR-048 | T105, T106, T107, T109, T111, T112 |
| FR-049 | T105, T106, T107, T109, T111, T112 |
| FR-050 | T106, T107, T109, T111, T112 |
| FR-051 | T106, T107, T110, T111, T112 |
| FR-052 | T122, T125, T128, T130, T131 |
| FR-053 | T069, T076, T122, T125, T128, T130, T131 |
| FR-054 | T119, T122, T123, T125, T130, T131 |
| FR-055 | T083, T085, T089, T090, T091, T092, T100, T122, T125, T130, T131 |
| FR-056 | T083, T086, T122, T125, T130, T131 |
| FR-057 | T118, T120, T122, T123, T125, T128, T130, T131 |
| FR-058 | T122, T125, T129, T130, T131 |
| FR-059 | T122, T125, T129, T130, T131 |
| FR-060 | T119, T120, T122, T123, T125, T130, T131 |
| FR-061 | T120, T122, T123, T125, T130, T131 |
| FR-062 | T119, T121, T122, T124, T125, T129, T130, T131, T135 |
| FR-063 | T083, T086, T089, T091, T101, T135 |
| FR-064 | T134, T135, T136, T138, T139, T140, T143, T146 |
| FR-065 | T134, T135, T136, T138, T139, T140 |
| FR-066 | T069, T071, T076, T077, T082, T085, T101, T122, T135 |
| FR-067 | T070, T071, T077, T082, T085, T088, T089, T091, T101, T106, T112, T122, T129, T131, T135, T140, T142 |
| FR-068 | T069, T076, T083, T101, T106 |
| FR-069 | T083, T092 |
| FR-070 | T083, T086 |
| FR-071 | T034, T055, T062, T067, T092, T102, T111, T112, T130, T132, T140 |
| FR-072 | T014, T018, T019, T061, T067, T102, T112, T132, T140 |
| FR-073 | T031, T042, T067, T102, T112, T128, T132, T140, T146, T153 |
| SC-001 | T039 |
| SC-002 | T039, T040 |
| SC-003 | T152 |
| SC-004 | T052, T150, T151 |
| SC-005 | T051, T066, T135, T140 |
| SC-006 | T094, T100 |
| SC-007 | T148, T151 |
| SC-008 | T115, T116, T126, T151 |
| SC-009 | T148, T152 |
| SC-010 | T126, T149, T151 |
| SC-011 | T082, T101, T122, T131, T135 |
| SC-012 | T103, T152 |
| SC-013 | T042, T067, T102, T132, T154, T155 |

## Coverage: screens to tasks

| Screen | Check: tasks |
|---|---|
| H1 | H1.1: T094, T100; H1.2: T094, T098; H1.3: T094, T100; H1.4: T094, T098 |
| G1 | G1.1: T090, T100; G1.2: T100; G1.3: T100; G1.4: T080; G1.5: T092, T100; G1.M: T092, T102 |
| G2 | G2.1: T109, T112; G2.2: T109, T112; G2.3: T110, T112; G2.M: T111, T112 |
| G3 | G3.1: T109, T112; G3.2: T109, T112 |
| G4 | G4.1: T109, T112; G4.2: T112; G4.3: T109, T112; G4.4: T109, T112 |
| G5 | G5.1: T100; G5.2: T030, T040; G5.M: T034, T040 |
| G6 | G6.1: T039; G6.2: T039; G6.3: T039; G6.4: T028, T039 |
| G7 | G7.1: T131; G7.2: T128, T131; G7.3: T122, T131 |
| G8 | G8.1: T120, T128, T131; G8.2: T128, T131; G8.3: T122, T131; G8.4: T119, T131; G8.M: T130, T132 |
| G9 | G9.1: T129, T131; G9.2: T129, T131; G9.3: T129, T131 |
| G10 | G10.1: T100, T131; G10.2: T100; G10.3: T119, T131; G10.M: T092, T102 |
| G11 | G11.1: T083, T100; G11.2: T081, T100; G11.3: T080; G11.4: T134, T140; G11.M: T102 |
| G12 | G12.1: T142, T146; G12.2: T142, T146; G12.3: T142, T146 |
| G13 | G13.1: T082, T090, T101; G13.2: T082, T101 |
| R1 | R1.1: T040; R1.2: T039; R1.3: T028, T039 |
| R2 | R2.1: T040; R2.2: T040 |
| R3 | R3.1: T058, T065; R3.2: T058, T065; R3.3: T058, T065 |
| R4 | R4.1: T065, T140; R4.2: T059, T065, T140; R4.3: T065; R4.M: T062, T067 |
| R5 | R5.1: T051, T065, T140; R5.2: T051, T065; R5.3: T052, T150; R5.4: T051, T065; R5.5: T051, T065; R5.M: T062, T067 |
| S1 | S1.1: T022, T032, T041; S1.2: T040 |
