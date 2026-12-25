# Texts for README.md and CLAUDE.md

Neither file is edited by this feature: `README.md` holds the user's own uncommitted changes, and `CLAUDE.md` the
user's instructions. These texts are ready to paste.

## README.md

Under "Features", after "Voice or text input":

```markdown
- **Review before sending** — what you say waits in the message box, so you can correct a misheard word first; switch it off in Settings to send speech at once
- **Redo** — replace the last thing you said in a role-play; the old version, its reply and its audio are deleted
- **Guided practice** — the app tells you what you want to say, and you work out how to say it (see [Guided practice](#guided-practice))
```

New section, after "Podcasts":

```markdown
## Guided practice

Start a role-play with **Guided practice** when you don't know what to say. After each line of your partner,
a card shows a goal in English, such as "Say that you want two tickets for tomorrow morning." You say or
type it in your own words.

- **Hints** open one at a time: key words, the start of a sentence, then a full phrase you can listen to.
- **Your meaning is checked, not your grammar.** If a part is missing, the card names it. You can try again
  or press **Continue** to go on as you said it.
- **Something else** gives you a different goal.
- **Redo** replaces your last message, with its goal and hints back on the card.

Goals and checks come from the model you chose in Settings, and can be wrong or slow. They have not yet
been measured on the default local model.
```

In the environment table, in place of the `OPEN_LANGUAGE_DB_PATH` row:

```markdown
| `OPEN_LANGUAGE_DB_PATH` | `~/.open-language/app.db` | SQLite database file. Spoken audio is kept in a `tts_cache` folder beside it |
```

Under "Enabling Claude", in "What is sent to Anthropic", in place of the bracket:

```markdown
(grammar checks, translations, word lookups, corrections, and the goals, hints and checks of guided practice)
```

## CLAUDE.md

Overview: at the end of the "Features shipped so far" list, after "(011, experimental)" (the "and" before "configurable
podcast shows" then goes):

```markdown
, and guided speaking: speech reviewed before it is sent, redo of the latest message, and guided practice, where the app says what to say and the learner works out how (012)
```

Domain modules, after the 011 paragraph:

```markdown
`backend/app/guided_practice/` (012) is a compartmentalised domain that exports only `router`: three tables
(`guided_goals`, `guided_attempts`, `guided_sessions`), its own prompts, and `services/`. The server works out
`next_step` from saved rows (`services/state.py`, pure), and an attempt is not a message until it joins. No lock
is held while a model works: each result is saved by one conditional write (`attempt_id`, `check_number`, `round`,
`state_number`) and thrown away if it is no longer wanted; `OncePerKey` keeps the same goal from being made twice.
The model writes goals and hints, and pure code judges them (`goal_rules.py`, `hint_rules.py`, `goal_act.py`). The
meaning check gets its own provider copy (`get_meaning_check_llm`: temperature 0, 30 s), and its feedback is worded
in code. The partner never sees a goal or an attempt. Redo goes through `services/storage/exchanges.py`: insert
first, delete second, in one transaction, so a message id is never reused; never delete messages in another order.
One streamed reply per conversation is guarded by `TurnLocks` (`conversation_turns/`, shared with podcasts).
Speech files live in `Settings.tts_cache_dir`, beside the configured database, and background work opens storage of
its own (`get_background_storage`), never the request's.
```

Recent Changes, at the top:

```markdown
- **012-guided-speaking**: speech waits in the message box before it is sent (Review before sending, on by
  default), and reviewed text is corrected like typed text. **Redo** replaces the latest message in role-play and
  guided practice; the old exchange, its notes and its audio are deleted, and the session and Summary are rebuilt.
  **Guided practice** is a role-play with a goal in the learner's language after each partner line, three hints
  opened one at a time, a check of the meaning with Try again or Continue, and Something else for another goal.
  Four additive tables, two additive columns. Every backend test run now uses a temporary database. Quality and
  speed are **not measured on `llama3.1:8b`** (SC-004, SC-007, SC-008, SC-010); on Claude (`sonnet`) SC-010 would
  be missed: 12 of 16 checks within 5 s, 9 of 16 next turns within 8 s (docs/architecture.md § "Open items")
```

The last line, which names the current plan, would become `specs/012-guided-speaking/plan.md`. If guided practice gets
the experimental label, add ", experimental" after "(012" and "**Shipped as experimental**" to the entry.
