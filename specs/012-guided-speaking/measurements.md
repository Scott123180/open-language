# Measurements: guided practice and redo

By the user's instruction, live checks run on Claude for now. Figures from Claude say nothing about the app's default,
`llama3.1:8b` on Ollama.

## Not measured on `llama3.1:8b`

The quality targets SC-004, SC-007 and SC-008, and the speed target SC-010 ("on the default local setup"). They
stay open until someone runs the benchmarks with `OPEN_LANGUAGE_BENCH_PROVIDER=ollama`.

## Meaning check (SC-008, T126)

`test_meaning_check_benchmark.py`, the fixed set of 40 attempts, 24 Dec 2026.

| Run | Provider, model | Accepted (target 18 of 20) | Caught (target 15 of 20) | Right part named | Failed | Median | p90 |
|---|---|---|---|---|---|---|---|
| 1, first prompt | Claude Code, sonnet | 20 | 20 | 20 | 0 | 3.3 s | 7.4 s |

- One run, and Claude's answers can differ between runs. The goals in the set were also written by Claude (sonnet).
- The machine was running other tests at the time. p90 is above the 5 s that SC-010 asks of the local setup.
- The prompt was not changed after this run.
- What the set leaves out: no attempt is off topic, and both English attempts are close to the goal's own words. Most
  of the bad attempts are clear cases, so real learners may be harder to judge.

## Prompt trials with the app's own goal and hint writers (Claude Code, sonnet, 24 Dec 2026)

| What | Calls | Rewrites | Seconds for one |
|---|---|---|---|
| Goals, first prompt | 6 | 0 | 2.8 to 6.8 |
| Goals, one thing for each detail | 6 | 0 | 2.6 to 5.5 |
| Goals of the evaluation set | 19 | 0 | not kept |
| Hints | 5 | 0 | 2.3 to 3.9 |

## Five goals in each language, played in the app (T103)

Claude Code, sonnet, low effort; level Natural; "Buy a Train Ticket"; code at `d3c2e71`; 24 Dec 2026, on a busy machine.
The answers were typed by an agent. 18 goals were made, 0 of them rewritten.

| Seconds | Spanish | German | Italian |
|---|---|---|---|
| First press to first goal | 3.5 | 12.8 | 4.5 |
| Reply plus next goal | 7.3, 4.9, 7.4, 4.3, 4.9 | 4.5, 9.3, 7.7, 8.5, 7.4 | 4.9, 4.4, failed, 8.6, 12.6 |
| Check, accepted | 4.5, 4.3, 2.1, 3.2, 2.4 | 2.2, 3.1, 3.7, 4.4, 2.2 | 2.0, 2.2, not recorded, 7.2, 10.8 |
| Check, missed on purpose | 11.2 or 13.2 | | 11.2 or 13.2 |

- The failure was a server error after 16 spoken lines: each lost a database connection. It is fixed in `1faf106`,
  with a test. The live run was not repeated.
- At Natural the partner's lines hold Markdown, emoji and stage directions, and several questions at once, so goals
  bundle up to three things. Example: "Say that you will pay by card, and ask which platform the train leaves from."
