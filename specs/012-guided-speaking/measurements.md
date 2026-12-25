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
- The prompt was not changed after this run. `goal_act.py` was, twice, but it gives the same act for all 19 goals of the
  set, so the model would be asked the same questions, and the run was not repeated.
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

## Goal quality (SC-007, and a stand-in for SC-009)

`test_goal_benchmark.py`, ten conversations of five goals, Claude Code, sonnet, 24 Dec 2026. Eight have a live
partner, in eight scenarios, every practice language and every level; in the other two, every partner line ends the scene.

| What | Result | Target |
|---|---|---|
| Goals that fit the partner's last line | 45 or 46 clearly; the rest are doubtful | 45 of 50 |
| Goals that a yes, a no or one word can meet | 0 | 0 |
| Goals with words of the practice language, other than names | 0 | 0 |
| Goals accepted at the first try | 50 | |
| Goals that repeat an example from the prompt | 4 | |
| Hint phrases with English words | 0 | |
| Median words in the 25 Beginner phrases | 8 | 4 (SC-009, for learners' attempts) |
| Seconds for a goal | median 4.0, p90 6.6 | |
| Seconds for the hints | median 3.7 | |

- The fit was judged by Claude (three agents), not by a person. One counted 9 as doubtful too (the phrase asks
  something else than the goal), so the target is met with nothing to spare. The others (42, 44, 47, 50) come after a goodbye, for
  example "Ask for two bottles of water for your children." after "¡Hasta la próxima!".
- SC-009 is about what learners say, so it stays open. The median of 8 comes partly from goals that hold two things:
  5 of the 25 Beginner goals join a statement and a question, and 13 of the 25 phrases have two or more sentences.

### Beginner goals again, after a change for FR-038

At Beginner a goal must be sayable in one short sentence, and the first run missed that. The Beginner prompts and rules
were changed, those of the other levels were not, and the five Beginner conversations (25 goals) ran again on 25 Dec 2026.

| Beginner goals | First run | Now |
|---|---|---|
| Join a statement and a question | 5 of 25 | 0 of 25 |
| Hint phrase of more than one sentence | 13 of 25 | 0 of 25 |
| Accepted at the first try | 25 | 25 |
| Median words in the phrase (range) | 8 (5 to 11) | 8 (5 to 11) |
| Seconds for a goal, median and p90 | 5.3, 8.3 | 3.5, 6.0 |

- The rule for joined goals had nothing to refuse, so the live run shows only that the prompt works. After the run it was
  loosened for short openings; it judges all 75 saved goals as before.
- Doubtful fits: one asks about the museum instead of answering "Do you see the old church?". Three or four, after a
  goodbye, start a new need, which FR-035 allows. With the 25 unchanged goals of the other levels, all judged to fit,
  that makes 45 or 46 of 50 again.

## Speed of a turn (SC-010)

`test_guided_turn_benchmark.py`, 16 turns, Claude Code, sonnet, 24 Dec 2026, on a machine that was also running tests.

| What | Within the limit | Median | p90 |
|---|---|---|---|
| Check result, limit 5 s | 12 of 16 | 3.4 s | 6.1 s |
| Reply and next goal, limit 8 s | 9 of 16 | 7.6 s | 12.3 s |

SC-010 is set for the default local setup, where it is not measured. On Claude, these figures would miss its 90%.

The goal takes most of the time (median 5.5 s; the reply 1.1 s). There were no rewrites and no failed checks.
Each answer was the app's own hint phrase, so all were accepted. The voice was a stand-in, so reading aloud added no load.

## Redo: the withdrawn words are gone (SC-004)

`test_redo_recall_benchmark.py`, ten role-plays with two redos each, Claude Code, sonnet, 24 and 25 Dec 2026.

| What | Result | Target |
|---|---|---|
| Later replies that mention the withdrawn fact | 0 of 60 | 0 |
| Summaries that mention it, in either language | 0 of 20 | 0 |
| Control: replies before the redo that did mention it | 19 of 20 | |

The search looks for the fact's own words; an agent also read all replies and Summaries and found no paraphrase. The
first run stopped in group 7 at Claude's usage limit, and groups 7 to 10 ran the next day.

## The finished feature, played live in a browser (T152; SC-003, SC-012)

Claude Code, sonnet, low effort; the app's own production mode at `80490da`; real Piper voices; 25 Dec 2026, on a machine
with a load of 9 to 11. An agent read the screen and typed every answer. The microphone was not used.

| Session | Level | Five goals reached | Seconds to the first goal |
|---|---|---|---|
| Spanish, Buy a Train Ticket | Beginner | yes | 10.0 |
| German, Check Into a Hotel | Intermediate | yes | 3.6 |
| Italian, Report a Lost Item, at 360 by 640 | Elementary | yes, and ten more | 3.3 |

- Each session had three hints, a deliberate miss with Try again, Something else, Continue after a miss, and a redo.
- All 30 checks: median 3.6 s, slowest 25.7 s. Verdict to the next goal: median 5.3 s, slowest 31.8 s.
- 17 partner lines were spoken in one chat without a server error, so the fault fixed in `1faf106` did not come back.
- One right answer was refused twice: the goal said "your paper", which only the partner's line explains, and the check does
  not see that line. Continue worked.
- SC-003 (15 s for a redo): the app itself needs 0.6 s from Redo until the old exchange is gone. A script pressed the
  buttons, so a learner's reading and typing are not measured.
- SC-009 stays open: its real measure, the median attempt at Beginner, needs a learner.

## Accessibility check (T153)

A script in Chromium went through the tab order, the accessible names and the text contrast of 15 states in both themes at
1280 by 720 (25 Dec 2026). No real screen reader, other browser or real phone was used, and the contrast of icons, borders
and focus rings was not measured. "Older" means that it was so before this feature, app-wide; it was not changed.

| Screen | Keyboard | Names | Contrast, light | Contrast, dark |
|---|---|---|---|---|
| Home | Pass | Pass | Fail (older): white on teal 3.74 | Pass |
| Chat | Fail (older): no focus ring on the record button | Pass | Fail (older): teal 3.74 | Fail (older): placeholder 3.52 |
| Guided practice | Fail (older): record button | Pass | Fail (older colours): teal 3.74, also on Try again; placeholder 4.38 while the box is off | Fail (older): placeholder 3.52, or 3.87 while the box is off |
| Settings | Pass | Pass | Fail (older): teal 3.74; selected option 4.33 | Pass |
| Podcast episode | Fail (older): record button | Pass | Fail (older): teal 3.74 | Fail (older): placeholder 3.52 |

- The exchange that is being redone has 1.8 to 4.0: that is the approved 45%.
- Older, too: no focus ring on the expression helper field, error banner text 4.41 in light, and several links and small
  buttons 21 to 35 px high.
- At 360 by 640, a goal of about 260 characters can cover part of the Listen button when that gets focus.

## Wireframe check (T155, SC-013)

A fresh `wireframe-checker` agent, 25 Dec 2026, commit `339d44c`: **20 of 20 screens and all 72 traceability rows passed**, the
motion rows both with motion and with reduced motion. All screens were compared with intercepted responses; all but G5 and
G13 were also seen live, in Spanish, with the real server, Claude Code (sonnet), Whisper on the CPU and Piper.

| Screen | Rows passed | Seen live |
|---|---|---|
| H1 | 1 to 4 | 1, 2, 4 |
| G1 | 1 to 5, motion | all but 2 |
| G2 | 1 to 3, motion | 1 to 3 |
| G3 | 1, 2 | both |
| G4 | 1 to 4 | 1, 2, 4 |
| G5 | 1, 2, motion | none |
| G6 | 1 to 4 | 1 to 3 |
| G7 | 1 to 3 | 1, 2 |
| G8 | 1 to 4, motion | 1 to 4 |
| G9 | 1 to 3 | 1, 2 |
| G10 | 1 to 3, motion | all |
| G11 | 1 to 4, motion | all |
| G12 | 1 to 3 | all |
| G13 | 1, 2 | none |
| R1 | 1 to 3 | all, not in a podcast |
| R2 | 1, 2 | 1 |
| R3 | 1 to 3 | 1 |
| R4 | 1 to 3, motion | all |
| R5 | 1 to 5, motion | all but 5 |
| S1 | 1, 2 | role-play |

Not seen live: podcasts, German and Italian (T152 covers those two), a failed check, goal, hint or swap. The 30-second limit
of a check was not tried in the browser.

The last full pass, at `154d077` after two small style fixes, had the same result: 20 of 20 screens. 65 rows were checked
again; the seven that depend on a real model (G1.4, G8.4, G10.3, G11.1 to G11.3, R5.3) keep their live result, as no backend
file had changed.
