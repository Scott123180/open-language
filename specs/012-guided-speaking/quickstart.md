# Quickstart: validating Guided Speaking, Review and Redo

**Feature**: `012-guided-speaking` | **Contracts**: [api.md](contracts/api.md), [ui-state.md](contracts/ui-state.md)

Run commands from the repository root.

## 1. Before you start

- `backend/.venv` and `frontend/node_modules` as for any feature. There are no new packages.
- On this Ubuntu, Playwright cannot download its browser: `export PLAYWRIGHT_CHROMIUM_PATH=/snap/bin/chromium`.
- For §3 and §4: Claude through the signed-in Claude Code, and the Piper voices. Choose Claude in the scratch
  database's settings. The user asked for Claude here because this machine is slow with a local model.
- **Use a scratch database for every hand check**, never your own history:
  `export OPEN_LANGUAGE_DB_PATH=/tmp/guided-check/app.db`. From phase 1 on, speech is kept beside that file, in
  `/tmp/guided-check/tts_cache`. Before phase 1 is built, audio goes to your own folder whatever the database, so do
  not run the app by hand with a scratch database before then.
- With Claude as the partner, also set `OPEN_LANGUAGE_CLAUDE_WORKDIR=/tmp/guided-check/claude-workdir` and
  `OPEN_LANGUAGE_CLAUDE_LOG_DIR=/tmp/guided-check/claude-logs`.
- pytest makes its own temporary database (`backend/tests/conftest.py`).

## 2. Automated checks

```bash
cd backend && .venv/bin/pytest && .venv/bin/ruff check . && .venv/bin/black --check .
cd ../frontend && npm run lint && npm test -- --run && npm run build && npm run test:e2e
```

Expected: no failures, no skips, 90% coverage. `npm run build` writes to `backend/static`; do not commit it.

| Proves | Test |
|---|---|
| FR-004, FR-005, FR-010 | `messageBox.test.ts`: the spec's table, typed and pasted |
| FR-008 | Strict and Gentle with low confidence, reviewed and not reviewed |
| FR-019 to FR-024 | `test_chat_redo.py`: rows, notes, tool results and audio gone; saved words kept; ids only grow; the old Summary not served |
| FR-021 | Session tests for both providers: the withdrawn text is in nothing sent afterwards |
| FR-025, FR-026, SC-005 | A redo refused, cut off before saving, and with a failing reply |
| FR-027 | Strict: redo after one try, after two, and after a repeat request |
| FR-065 to FR-067 | One test for each cell of the two tables in data-model §6. The model stub waits for a signal, so a test can act during a call. Among them: reload during a redo check, then let it accept: old exchange intact; Redo and Cancel while the next goal is written; hints and swap after a cancelled check; End Chat during each call |
| Same goal twice | Two requests for one goal: one model call, one current goal |
| Cache folder | Beside the configured database for every reader and writer, and today's path by default |
| FR-062 | A check past its deadline reads as failed, and its late result changes nothing |
| FR-019, audio | A redo that lands during `GET /audio/tts/{id}`: 404, no file left, no 500 |
| FR-045 | Every guided test that depends on a language runs for each practice language |
| Upgrade | A frozen `schema_011.sql` with a conversation and settings opens with review on |

New Playwright files: `review-before-sending.spec.ts`, `redo.spec.ts`, `guided-practice.spec.ts`,
`guided-hints.spec.ts`, `guided-meaning-check.spec.ts`, `guided-redo.spec.ts`, `guided-layout.spec.ts` and
`reduced-motion.spec.ts`.

## 3. Checks with the real model

Claude is used unless `OPEN_LANGUAGE_BENCH_PROVIDER=ollama` is set, and `OPEN_LANGUAGE_BENCH_MODEL` picks a model.
With Ollama, run one at a time with nothing else using the model. Figures from Claude say nothing about
`llama3.1:8b`, whose targets stay open until they are measured with it.

```bash
cd backend
for i in 1 2 3 4; do .venv/bin/pytest -m benchmark --no-cov -s tests/integration/guided_practice/test_meaning_check_benchmark.py -k "group_$i"; done
```

| Benchmark | Groups | Reports | Target |
|---|---|---|---|
| `test_meaning_check_benchmark.py` | 4 of 10 attempts | Accepted, caught, how often a named part was really missing, seconds | SC-008: 18 of 20 and 15 of 20. SC-010: 5 s |
| `test_goal_benchmark.py` | 10 of 5 goals, two of them with partner lines that end the scene | The goals as a review sheet, rewrites, foreign words, phrase length at Beginner | SC-007, read by a person. SC-009 (stand-in) |
| `test_guided_turn_benchmark.py` | 4 of 4 turns | Seconds for reply and for goal | SC-010: 8 s |
| `test_redo_recall_benchmark.py` | 10 of 2 redos | Replies and Summaries that mention the withdrawn fact | SC-004: 0 |

Each group adds to a results file outside the repository, and the last one prints the totals. The set of 40
attempts is fixed before any prompt is changed, and is not the one used in research R9. Its goals and details are taken
from the goal writer's own output. Among the 20 bad attempts, at least five have the right details with the
wrong act: a request instead of a question, a statement instead of a question, yes for no, and no for yes.

## 4. By hand

1. **Review** (SC-001, SC-002): role-play and a podcast. Record, see the words in the box, fix one, send.
   Type "Hola," first, then record. Turn review off in Settings, restart the app, and check that speech is
   sent when you stop.
2. **Redo** (SC-003): exchange three turns, redo the third with Summary open. The old lines fold away, the
   Summary changes, and the first two turns stay. Reload: the old version does not return. Time it.
3. **Guided practice** (SC-006, SC-011, SC-012): in each practice language, one press to the first goal, then
   five goals. Leave out a detail, try again, and use Continue once. Open all three hints and listen.
4. **Failures**: make the partner unavailable during a check, then during a reply (with a scratch backend, set
   `OPEN_LANGUAGE_CLAUDE_EXECUTABLE` to a script that fails on demand). Each offers Retry, and nothing is lost.
   Continue still adds the attempt to the chat, and the reply then offers Retry until the partner is back.
5. **Leaving**: go through the FR-067 table with reload at each state.
6. **SC-009**: with a learner at Beginner, count the words of each attempt. The median should be four or more. This stays open until a learner has done it.
7. **Accessibility** (FR-073): the whole of 1 to 3 with the keyboard alone, then with a screen reader, in both
   themes and at 360 × 640.
8. **SC-013**: run the `wireframe-checker` agent over every row of the traceability table, once normally and
   once with reduced motion.
