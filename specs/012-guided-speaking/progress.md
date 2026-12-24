# Progress: 012 guided speaking, review and redo

**Stage**: 5 Build. Phases 0 and 1 being built (backend T001, T004, 1A; frontend T002, T003, 1B). **Next**: gate, commit, stage-reviewer on the diff, then 2A.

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

Working method for the build: builders do not commit; the coordinator runs the gate, commits by path, has the
commit range reviewed, and commits the fixes. Task boxes are ticked by the coordinator.

## Decisions

Beyond `brief.md`, in the spec:

- Recording again keeps text typed before the heard text and replaces the rest (FR-004, FR-005). Known and accepted: changing one of two letters of heard text ("Sí") makes the rest count as typed.
- Redo in guided practice keeps the old exchange, dimmed, until the new attempt is accepted or continued.
- Redo waits while an attempt is being checked, missed, or its check failed. Something else is hidden during a redo.
- Unsent text set aside by Redo returns on Cancel and is dropped once the exchange is replaced.
- The moving bars replace the box while recording in role-play and podcasts too.
- "Reopening" means reloading the chat or returning to its address; Past Chats still does not resume a chat.
- A check that takes over 30 seconds counts as failed.

In the plan:

- The meaning check asks about each detail of the goal, and about the act only for questions and yes/no goals.
- Speech files move beside the configured database (default path unchanged), and pytest gets its own database: before, scratch runs could touch the user's audio and tests opened the user's database.
- The box stays usable while Something else is being prepared; sending then drops the swap.
- A cancelled check is ignored, not stopped. "Ask for..." goals get no check of the act.

## Open problems

- SC-010 will probably be missed on this machine (MX150, about 6 tokens a second): in trials the check took 6 to 7 s against 5 s, and a reply with the next goal 13 to 15 s against 8 s. Measure in phase 9, report, propose the experimental label; the user decides.
- Goal, hint and check prompts are untested with Claude.

## Notes for later parts

From 1B (frontend), done: 965 Vitest, 374 Playwright, `tsc -b` clean.

- If `fetch` itself fails, `streamChatMessage` and `streamChatOpen` reject instead of calling `onError`, and the chat stays locked (old fault). 2B or 3C must handle it (FR-025).
- A reply that fails part-way leaves its partial bubble in role-play, as before. Redo and guided practice must remove it.
- `MessageBubble` children: pass `undefined`, not an empty element, when there is nothing to show.
- T035 also deletes `src/hooks/chat/useChatInput.ts`; it holds the "microphone denied" check, which needs a unit test.
- `Chat.tsx` passes `conversation` as null while loading or if loading failed. T092 must decide the screen for that case.
- The ESLint 20-line rule covers only the files listed in `.eslintrc.json`: add the new folders (2B).
- Run Playwright with `--reporter=line`; the default writes `frontend/playwright-report/`, which git does not ignore.
