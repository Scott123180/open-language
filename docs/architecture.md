# Open Language — Architecture

**Status:** Living document · **Last updated:** 2026-12-25 · **Audience:** human contributors and LLM agents

This document explains what Open Language is, how it is put together, and — most importantly — **why** it
is put together that way. Where a decision looks unusual, the rationale is stated inline rather than left
for the reader to reverse-engineer.

Companion documents:

| Document | Covers |
|---|---|
| [README.md](../README.md) | Install, run, prerequisites |
| [CLAUDE.md](../CLAUDE.md) | Coding rules enforced on every change |
| [.specify/memory/constitution.md](../.specify/memory/constitution.md) | The governance rules those coding rules derive from |
| [docs/design-system.md](design-system.md) | Visual tokens, component patterns, dark mode, accessibility |
| [specs/](../specs/) | Per-feature spec → plan → tasks artifacts |
| [reference/TRANSCRIPTION_INTEGRATION.md](../reference/TRANSCRIPTION_INTEGRATION.md) | Reference notes on the faster-whisper / CUDA integration |

---

## 1. What this project is

Open Language is a **privacy-first spoken language-practice application, local by default**. A learner
picks a role-play scenario ("buy a train ticket"), speaks or types in their target language, and an AI
partner answers in character — out loud. Along the way the learner can ask for grammar feedback,
translations, alternative phrasings, and word lookups; save unknown words; and later drill those words
with spaced-repetition flashcards.

### The one decision everything else follows from

**Every AI capability sits behind a provider interface, and the default provider for each one runs on
the user's own machine.** By default there is no cloud, no API key, and no account:

- Speech-to-text: `faster-whisper`, loaded in-process — always local
- Language model: `Ollama` serving `llama3.1:8b` on `localhost:11434` — the default. Claude, through the
  learner's own signed-in Claude Code, is an opt-in alternative (feature 004)
- Text-to-speech: `Piper`, loaded in-process from local `.onnx` voice files — always local
- Persistence: a single SQLite file under `~/.open-language/`, with the spoken audio in a folder beside it

**Why local is the default.** Practising a language means saying clumsy, personal, embarrassing things
thousands of times. Shipping that audio to a third party is a real privacy cost, and metered API calls
make a learner ration the exact behaviour the app exists to encourage. A local default removes both
problems for every learner who doesn't choose otherwise — and speech never leaves the machine at all.

**Why it is a default and not a rule.** A local 8B model has limits a learner may reasonably want to
trade away; correction quality is the clearest case (see [Open items](#open-items-and-known-debt)). So
each capability is a swappable provider (constitution Principle VI):

- Feature code depends on an interface (`LLMProvider`, `StructuredLLMProvider`,
  `SessionCapableProvider`, `STTProvider`, `TTSProvider`), never on a concrete provider.
- One registry per capability turns the saved choice into a provider. For the language model that is
  `build_llm_provider()` in `services/llm/registry.py`, and provider ids are listed only in
  `services/llm/catalog.py`.
- A cloud provider is used only once the learner selects it, and selecting it shows what leaves the
  machine. The app never stores or logs credentials: Claude authenticates through Claude Code's own
  sign-in, and the app refuses an API-key login so usage always draws on the learner's plan.
- There is no silent fallback. If the selected provider fails, the learner is told what to do next.

The local default still shapes almost every other choice in this document:

- **No auth, no multi-tenancy, no rate limiting.** One user, one machine, one database file.
- **No "offline mode".** The default stack has no online mode to contrast it with. A learner who picks
  Claude gets a plain-language message when it can't be reached, not a degraded mode.
- **Latency is CPU/GPU-bound, not network-bound** on the default stack. Optimisation effort goes into
  model loading, keeping models loaded between turns, thread offloading, and caching results.
- **Heavy work must leave the event loop.** Whisper, Piper, Ollama, and `claude` subprocess calls are
  blocking. Every one of them is wrapped in `run_in_executor`, because a single slow synthesis would
  otherwise freeze the whole single-process app.
- **Caching is aggressive and permanent.** A TTS clip or an LLM explanation costs seconds of compute, so
  results are written to SQLite or to disk and never recomputed. A redo (012) is the one thing that deletes
  them, together with the message they belong to.

---

## 2. System context

```mermaid
flowchart TB
    User(["Learner"])

    subgraph Browser["Browser — localhost:5173 dev / :8000 prod"]
        SPA["React 18 SPA<br/>Vite · React Router · TanStack Query"]
        MIC["MediaRecorder<br/>WebM/Opus capture"]
        AUD["HTMLAudioElement<br/>playback + playbackRate"]
    end

    subgraph Backend["FastAPI — Uvicorn, single process"]
        API["/api routers"]
        SVC["Service layer<br/>behind ABCs"]
    end

    subgraph Local["Local machine only"]
        WHISPER["faster-whisper<br/>in-process, CUDA or CPU"]
        PIPER["Piper TTS<br/>in-process ONNX"]
        OLLAMA["Ollama daemon<br/>llama3.1:8b"]
        FFMPEG["ffmpeg<br/>subprocess"]
        DB[("SQLite<br/>~/.open-language/app.db<br/>WAL mode")]
        CACHE[("TTS cache<br/>tts_cache/*.wav<br/>beside the database")]
    end

    User --> SPA
    SPA <--> MIC
    SPA <--> AUD
    SPA -- "fetch + SSE over /api" --> API
    API --> SVC
    SVC --> WHISPER
    SVC --> PIPER
    SVC -- "HTTP localhost:11434" --> OLLAMA
    SVC --> FFMPEG
    SVC --> DB
    SVC --> CACHE

    subgraph OptIn["Opt-in — only while the learner has selected Claude"]
        CC["claude -p subprocess<br/>learner's Claude Code sign-in<br/>no tools · empty workdir"]
        ANTH["Anthropic<br/>billed to the learner's Claude plan"]
    end

    SVC -. "stdin / stdout, text only" .-> CC
    CC -. "HTTPS" .-> ANTH

    style Local fill:#0d948820,stroke:#0d9488
    style Browser fill:#78716c20,stroke:#78716c
    style OptIn fill:#78716c10,stroke:#78716c,stroke-dasharray: 5 5
```

With the default providers nothing in this diagram crosses the machine boundary: the only network call
in the runtime is `localhost:11434` to Ollama. Selecting Claude adds the dashed path. Conversation and
learning-tool text then goes to Anthropic through the learner's own Claude Code; audio never does,
because speech recognition and the voice have no cloud provider.

---

## 3. How this codebase gets built: spec-driven development

This is not a repository where someone opened an editor and started typing. It is built with
**SpecKit v0.3.0**, a spec-driven development (SDD) framework, under a written **constitution**.
Understanding that is a prerequisite to contributing — human or agent.

### The workflow

```mermaid
flowchart LR
    A["/speckit.specify<br/><b>spec.md</b><br/>user stories P1/P2/P3<br/>functional requirements<br/>success criteria"]
    B["/speckit.clarify<br/>ambiguities resolved<br/>answers written back<br/>into spec.md"]
    C["/speckit.plan<br/><b>plan.md + research.md</b><br/>tech decisions with<br/>alternatives rejected"]
    D["/speckit.tasks<br/><b>tasks.md</b><br/>dependency-ordered<br/>exact file paths"]
    E["/speckit.implement<br/>TDD, phase by phase"]
    F["/speckit.checklist<br/>quality gates"]
    G["/speckit.analyze<br/>cross-artifact<br/>consistency"]

    A --> B --> C --> D --> E --> F --> G

    CONST{{"constitution.md<br/>v1.1.0"}}
    CONST -. "gates every phase" .-> C
    CONST -.-> E
    CONST -.-> F

    style CONST fill:#d9770620,stroke:#d97706
```

Every feature leaves a permanent paper trail in `specs/<NNN>-<slug>/`:

```
specs/001-speak-roleplay-chat/
├── spec.md          What and why, in user-facing terms. No technology named.
├── research.md      Every technical decision, its rationale, and what was rejected.
├── plan.md          Technical context + a Constitution Check gate table.
├── data-model.md    Entities, fields, relationships.
├── tasks.md         Dependency-ordered tasks with exact file paths.
├── quickstart.md    How to run/verify the feature.
├── contracts/       API and service-interface contracts, written before code.
└── checklists/      Pre-merge quality validation.
```

**Why keep all this?** Three reasons that matter in practice:

1. **`research.md` is the "why" archive.** When you wonder why the app converts WebM to WAV with an
   ffmpeg subprocess instead of handing bytes to Whisper, the answer is written down with the rejected
   alternatives (`pydub`: slower, same ffmpeg dependency; `soundfile`: cannot transcode). Nobody has to
   re-litigate it.
2. **`spec.md` clarifications are binding decisions.** Ambiguities are resolved once, recorded as Q/A,
   and encoded into requirements. The flashcard classification rules, for example, are not folklore —
   their precedence order was decided in a clarification session and is quoted verbatim in the docstring
   of `app/flashcards/services/classification.py`.
3. **Agents need seeding, not spelunking.** An LLM agent handed this repo can read one feature folder and
   know the intent, the constraints, and the rejected paths, instead of inferring intent from code.

### The constitution and its five principles

[`.specify/memory/constitution.md`](../.specify/memory/constitution.md) (v1.1.0, ratified 2026-03-15) is
the top of the rule hierarchy. It supersedes all other style guides.

| Principle | Practical effect in this codebase |
|---|---|
| **I. Clean Code** | Functions ≤ 20 lines. Names reveal intent — `conversation_repository`, never `conv_repo`. Comments explain *why*. Dead code is deleted, not commented out. |
| **II. SOLID** | Every external dependency sits behind an ABC. Violations must be justified in the plan's Complexity Tracking table. |
| **III. TDD (non-negotiable)** | No production code before a failing test. Red → Green → Refactor. 90% coverage is enforced by `--cov-fail-under=90` in `pyproject.toml` and by Vitest thresholds — the build fails, this is not an honour system. |
| **IV. Simple UI & UX** | One primary action per screen. Immediate feedback. Error messages say what to do next. Accessibility is a quality gate, not polish. |
| **V. Extensibility & Compartmentalization** | Each feature domain has one public interface. No direct cross-module imports. Extension points are declared as abstractions *before* the first concrete implementation. |

**Why a constitution at all?** The domain is open-ended — new languages, new exercise types, new
pedagogies, new local model backends. A project like that dies from accumulated coupling long before it
dies from missing features. The constitution front-loads the discipline that keeps growth *additive*.
Principle V is the load-bearing one: it is the reason the flashcards feature could be added as a whole
new domain in `app/flashcards/` without editing a single line of the chat feature.

---

## 4. Backend architecture

### Layers

```mermaid
flowchart TB
    subgraph L1["Transport — app/routers/, app/flashcards/router.py"]
        R1["scenarios"]:::r
        R2["conversations"]:::r
        R3["chat · SSE"]:::r
        R4["audio · STT/TTS"]:::r
        R5["learning"]:::r
        R6["vocabulary"]:::r
        R7["settings"]:::r
        R8["flashcards"]:::r
        R9["corrections"]:::r
        R10["guided practice"]:::r
    end

    subgraph L2["Composition — app/services/factory.py"]
        F["FastAPI Depends providers<br/>the ONLY place concretes are constructed"]
    end

    subgraph L3["Contracts — abstract base classes"]
        I1["LLMProvider"]:::i
        I2["STTProvider"]:::i
        I3["TTSProvider"]:::i
        I4["StorageProvider"]:::i
        I5["ScenarioProvider"]:::i
        I6["FlashcardStorageProvider"]:::i
        I7["StructuredLLMProvider"]:::i
        I8["CorrectionStorageProvider"]:::i
        I9["CorrectionEvaluator"]:::i
        I10["CorrectionStrategy"]:::i
        I11["SessionCapableProvider /<br/>ConversationSession"]:::i
        I12["GuidedStorage · MeaningCheck"]:::i
    end

    subgraph L4["Implementations"]
        C1["OllamaLLMProvider ·<br/>ClaudeCodeLLMProvider<br/>(via services/llm/registry.py)"]:::c
        C2["WhisperSTTProvider"]:::c
        C3["PiperTTSProvider"]:::c
        C4["SQLiteStorageProvider"]:::c
        C5["StaticScenarioProvider"]:::c
        C6["SQLiteFlashcardStorageProvider"]:::c
        C7["SQLiteCorrectionStorageProvider"]:::c
        C8["Off / Gentle / StrictCorrectionStrategy"]:::c
        C9["SQLiteGuidedStorage ·<br/>StructuredMeaningCheck"]:::c
    end

    subgraph L5["Domain services — pure logic, no I/O where possible"]
        S1["ClassificationEngine"]:::s
        S2["DeckGenerationService"]:::s
        S3["SpacedRepetitionService"]:::s
        S4["SessionService"]:::s
        S5["AnalyticsService"]:::s
        S6["LlmCacheService"]:::s
        S7["prompts/templates.py"]:::s
        S8["LlmCorrectionEvaluator"]:::s
        S9["CorrectionPauseTracker"]:::s
        S10["ConversationEngine<br/>+ session pool"]:::s
    end

    L1 --> L2
    L2 --> L3
    L3 -.->|"implemented by"| L4
    L1 --> L5
    L5 --> L3

    classDef r fill:#0d948815,stroke:#0d9488
    classDef i fill:#d9770615,stroke:#d97706
    classDef c fill:#78716c15,stroke:#78716c
    classDef s fill:#16a34a15,stroke:#16a34a
```

**The rule that shapes this diagram:** routers and domain services depend only on the ABC layer. The only
module allowed to name a concrete class is `factory.py` — and, for language models, the provider registry
it delegates to (`services/llm/registry.py`), where a saved provider id becomes a concrete class. This is Dependency Inversion applied literally,
and it buys three things:

- **Testability.** 323 backend tests run with zero models loaded. A fake `LLMProvider` is ten lines.
- **Swappability.** Replacing Piper with Coqui is one new class plus one line in the factory. Adding a
  language-model provider is a catalogue entry, a registry builder, and a session class — which is how
  Claude arrived in 004. No router changes.
- **Startup cost control.** Concrete providers are imported *inside* the factory functions, not at module
  top level, so importing a router does not drag in `faster_whisper` or `piper`.

### Dependency injection wiring

```mermaid
flowchart LR
    DB["get_db<br/>SQLAlchemy Session"] --> ST["get_storage<br/>SQLiteStorageProvider"]
    DB --> FST["get_flashcard_storage<br/>SQLiteFlashcardStorageProvider"]
    DB --> CST["get_correction_storage<br/>SQLiteCorrectionStorageProvider"]
    ST --> AS["get_app_settings<br/>AppSettingsRecord from DB"]
    AS --> LLM["get_llm / get_session_provider<br/>build_llm_provider(provider, model, effort)"]
    AS --> TTS["get_tts<br/>voice = settings.tts_voice"]
    AS --> STT["get_stt<br/>model = settings.whisper_model"]
    AS --> SLLM["get_structured_llm<br/>constrained JSON output"]
    AS --> CS["get_correction_strategy<br/>mode = settings.correction_mode"]
    SLLM --> CS
    CST --> CS
    SC["get_scenario_provider<br/>lru_cache singleton"]

    ENG["get_conversation_engine<br/>lru_cache singleton"]
    LLM --> EP(["router endpoint"])
    ENG --> EP
    TTS --> EP
    STT --> EP
    ST --> EP
    FST --> EP
    SC --> EP

    style AS fill:#d9770620,stroke:#d97706
```

Note the chain through `get_app_settings`. **Providers are built per-request from settings stored in the
database, not from process-level configuration.** That is what satisfies SC-005 from the spec — "a new
LLM model selected in settings takes effect on the next message without an application restart." There is
no reload, no restart, no cache to bust: the next request simply constructs a provider with the new model
name.

Two deliberate exceptions to per-request construction:

- `_stt_providers` is a module-level dict keyed by Whisper model size. Whisper model loading costs
  seconds; rebuilding it per request would be unusable. Changing the model in Settings loads the new one
  once and keeps both resident.
- `_get_scenario_provider` is `lru_cache`d because `StaticScenarioProvider` holds `_last_id` state to
  guarantee the "never the same scenario twice in a row" requirement (FR-003).

**Work that outlives its request opens storage of its own.** A request's database session is closed when the
request ends. Background speech therefore gets a `StorageOpener` (`get_background_storage`), and the series
memory keeper its own stores, both over `get_background_sessions`. Until 012 the speech thread used the
request's session after it was closed: each spoken reply checked out a connection that nobody returned, and
the pool ran out after 15.

### Configuration

`app/config.py` uses `pydantic-settings` with the `OPEN_LANGUAGE_` prefix, reading `backend/.env`.
A `field_validator` runs `expanduser()` on path settings so `~/...` in `.env` resolves correctly.

There are **two tiers of configuration**, and the distinction is intentional:

| Tier | Where | Changes | Examples |
|---|---|---|---|
| Deployment config | `.env` → `Settings` | Requires restart | db path, voice directory, Ollama URL, host/port, Whisper device |
| User preferences | `app_settings` table → `AppSettingsRecord` | Live, next request | LLM model, TTS voice, Whisper model size, target/native language, suggestion count |

Anything a learner would plausibly want to change mid-session lives in the database.

The speech cache has no setting of its own. `Settings.tts_cache_dir` is the `tts_cache` folder beside the
configured database (012), because speech files are named by ids that start at 1 in every database. A run on
a scratch database can then neither overwrite nor delete the learner's own audio.

### Database and migrations

`app/database.py` creates one engine with two PRAGMAs applied on every connect:

- `journal_mode=WAL` — lets the history screen read while a message write is in flight. Chosen in
  research Decision 5 over async SQLAlchemy, which adds complexity for no benefit at single-user scale.
- `foreign_keys=ON` — SQLite disables FK enforcement by default; the cascade rules below only work
  because this is switched on explicitly.

Migrations are deliberately primitive. There is no Alembic:

```python
Base.metadata.create_all(bind=_engine)   # new tables appear automatically
_migrate_db()                            # ALTER TABLE ADD COLUMN, idempotent by try/except
```

**Why no migration tool?** Research Decision 7: the database is a single file on one user's laptop, all
changes so far have been purely additive (new tables, new nullable/defaulted columns), and there is no
production fleet to coordinate. `_add_column_if_missing()` swallows the `OperationalError` that SQLite
raises when the column already exists.

`_add_column_if_missing()` tolerates exactly one failure — SQLite's `duplicate column name` — and
re-raises everything else, so a missing table or a malformed definition surfaces instead of leaving the
schema quietly wrong.

> **This is technical debt with a known expiry date.** It still cannot express a rename, a type change, a
> data backfill, or a rollback. The moment a change is not purely additive, this needs to become Alembic.
> Flagged here so nobody discovers it mid-incident.

---

### Language data and the language kit (008)

A practice language is data, never code. Each language has two generated TOML files:

| File | Holds | Read by |
|---|---|---|
| `app/language_data/languages/<code>.toml` | code, English name, display order, voices (key, display name, gender, locale, quality, speaking rate), podcast host names per voice gender, guest labels, voice-sample line | the app, through `app.language_data` |
| `tests/integration/practice_languages/evaluation/<code>.toml` | special letters, 5 scripted learner turns per scenario, 20 dictation sentences, loanwords | the benchmarks and their tests, through `evaluation_set.py` |

`app/language_data/` is a leaf package with a strict loader: an unknown, missing or mistyped key, or a
cross-file contradiction (duplicate code, order or voice key; a default voice that is not one of the
language's voices; a voice whose locale is another language's), raises `LanguageDataError` at import, so
the app refuses to start rather than run on bad data. `practice_languages/catalog.py` and
`services/tts/voices.py` adapt the records to the unchanged `PracticeLanguage` and `VoiceInfo` types;
`run.sh` downloads whatever `python -m app.language_data voice-keys` lists.

The files are written only by the **language kit** (`backend/language_kit/`, run through
`.claude/skills/language-kit/kit.sh`), developer tooling beside `app/` that the app never imports:

- `registry.py` lists every per-language requirement (14 today) with its destination file, who supplies
  it, the feature that needs it and its rules (one class each in `rules.py`). The pack template,
  validation, `check`, `backfill` and the canonical file layout are all generated from it, so a new
  per-language item is one `Requirement` plus one record field. A guard test fails while the two disagree.
- An agent fills one `pack.toml`; `apply` derives the rest (display order, a voice's name, locale and
  quality from the Piper catalogue), downloads and MD5-checks voices first, then swaps both files in
  atomically, restoring the first if the second fails. Rendering is canonical (`tomli-w`, registry key
  order), so `render(read(file)) == file` and every step can prove it changed nothing.
- `finish` chains apply → `verify` (every suite and linter, one line each, logs on disk) → `check` →
  `report`; every writing command appends to `run-log.jsonl`, and `report.md` is rendered from it.
- `bench` runs the language-independent adherence and transcription benchmarks
  (`OPEN_LANGUAGE_BENCH_LANGUAGE` / `OPEN_LANGUAGE_BENCH_OUT`); the foreign-word check counts words of
  English and every other catalogued language, and transcription runs every voice of the language.

Per-language working files (packs, run logs, reports, benchmark results and review sheets) live under
`specs/008-language-onboarding-kit/languages/<code>/`.

## 5. Data model

```mermaid
erDiagram
    CONVERSATIONS ||--o{ MESSAGES : "has"
    CONVERSATIONS ||--o| CONVERSATION_CORRECTION_STATE : "paused by"
    MESSAGES ||--o{ LEARNING_TOOL_RESULTS : "caches"
    MESSAGES ||--o{ MESSAGE_FEEDBACK : "annotated by"
    MESSAGES ||--o| CORRECTION_PAUSE_BEFORE : "preceded by pause"
    CONVERSATIONS ||--o{ GUIDED_GOALS : "guided by"
    CONVERSATIONS ||--o| GUIDED_ATTEMPTS : "waiting attempt"
    CONVERSATIONS ||--o| GUIDED_SESSIONS : "counted by"
    GUIDED_GOALS ||--o| GUIDED_ATTEMPTS : "answered by"
    CONVERSATIONS ||--o{ VOCABULARY_ITEMS : "sourced from"
    VOCABULARY_ITEMS ||--o{ DECK_CARDS : "appears as"
    VOCABULARY_ITEMS ||--o{ CARD_RESULTS : "rated in"
    VOCABULARY_ITEMS ||--o{ FLASHCARD_RATING_HISTORY : "rolling window"
    VOCABULARY_ITEMS ||--o| SPACED_REPETITION_SCHEDULE : "scheduled by"
    VOCABULARY_ITEMS ||--o{ WORD_LLM_CACHE : "explained by"
    DECKS ||--o{ DECK_CARDS : "contains"
    DECKS ||--o{ PRACTICE_SESSIONS : "practised in"
    PRACTICE_SESSIONS ||--o{ CARD_RESULTS : "records"
    PRACTICE_SESSIONS ||--o{ FLASHCARD_RATING_HISTORY : "produces"
    PRACTICE_SESSIONS ||--o| SESSION_CLASSIFICATION_SNAPSHOTS : "snapshots"

    CONVERSATIONS {
        int id PK
        string scenario_id
        string scenario_title
        string target_language
        string native_language
        enum status "active|completed"
        datetime started_at
        datetime ended_at
        string llm_model
        text custom_prompt "null unless user-authored scenario"
        bool is_guided "guided practice (012)"
    }
    MESSAGES {
        int id PK "never reused (012)"
        int conversation_id FK "CASCADE"
        enum role "user|assistant"
        text content
        enum input_source "voice|keyboard|null"
        datetime created_at
        string tts_audio_path "cached wav"
    }
    LEARNING_TOOL_RESULTS {
        int id PK
        int message_id FK "CASCADE"
        enum tool_type "grammar|translation|alternative_phrasing|word_lookup"
        string input_selection
        text result
        datetime created_at
    }
    VOCABULARY_ITEMS {
        int id PK
        string word "UNIQUE with target_language"
        string translation
        string target_language
        string native_language
        int source_conversation_id FK "SET NULL"
        datetime saved_at
        string classification "not_practiced|difficult|almost_learned|learned"
        bool manual_override
        string tts_cache_path
    }
    DECKS {
        int id PK
        string name
        string practice_mode "recall|listen|produce|fill_blank"
        string algorithm
        int requested_size
        datetime created_at
        datetime last_practiced_at
    }
    DECK_CARDS {
        int id PK
        int deck_id FK "CASCADE"
        int vocabulary_item_id FK "SET NULL"
        int position "UNIQUE per deck"
        string fill_blank_sentence "LLM-generated"
    }
    PRACTICE_SESSIONS {
        int id PK
        int deck_id FK "SET NULL — survives deck deletion"
        string practice_mode
        string algorithm
        datetime started_at
        datetime ended_at
        int total_cards
        int cards_reviewed
        int knew_it_count
        int guessed_count
        int didnt_know_count
        bool completed
    }
    CARD_RESULTS {
        int id PK
        int session_id FK "CASCADE"
        int vocabulary_item_id FK "SET NULL — survives word deletion"
        string rating "knew_it|guessed|didnt_know"
        string response_type
        text user_response
        datetime rated_at
    }
    FLASHCARD_RATING_HISTORY {
        int id PK
        int vocabulary_item_id FK "CASCADE"
        string rating
        datetime rated_at
        int session_id FK "CASCADE"
    }
    SPACED_REPETITION_SCHEDULE {
        int id PK
        int vocabulary_item_id FK "CASCADE, UNIQUE"
        int interval_stage
        datetime last_practiced_at
        datetime next_due_at
    }
    WORD_LLM_CACHE {
        int id PK
        int vocabulary_item_id FK "CASCADE"
        string cache_type "meanings|usage|phrases|similar"
        string language
        text content
        datetime generated_at
    }
    SESSION_CLASSIFICATION_SNAPSHOTS {
        int id PK
        int session_id FK "CASCADE"
        datetime snapshotted_at
        int not_practiced_count
        int difficult_count
        int almost_learned_count
        int learned_count
    }
```

The guided tables and `correction_pause_before` are described with their features in §6.

### Why the FK actions differ

The `ondelete` choices are not incidental — each encodes a product decision from a spec clarification.

- **`CASCADE`** where the child is meaningless without the parent: messages under a conversation,
  tool results under a message, rating history under a word.
- **`SET NULL`** where history must outlive its subject. Deleting a deck keeps its `practice_sessions`
  as orphans; deleting a word keeps its `card_results`. Both were explicit clarifications: *"allow
  deletion; historical records are retained as orphaned records so analytics remain intact."* A learner
  cleaning up their word list must not silently rewrite their own progress charts.

### Why some things are cached in tables

Three tables exist purely as caches, and all three exist because local inference is slow:

- `learning_tool_results` — unique on `(message_id, tool_type, input_selection)`, populated through a
  `get_or_create_learning_result(..., compute)` callback. Re-opening a grammar explanation you read five
  minutes ago is instant instead of a fresh LLM round-trip. The API returns `cached: true/false` so the UI
  can tell the truth about what just happened.
- `word_llm_cache` — unique on `(word, cache_type, language)`, holding LLM-generated meanings, usage
  examples, phrases, and similar words. Target: <10s first fetch, <1s cached.
- `messages.tts_audio_path` / `vocabulary_items.tts_cache_path` — pointers into
  the `tts_cache` folder beside the database (`~/.open-language/tts_cache/` by default). Audio synthesis is
  re-used for as long as its message or word exists; the row stores the path, the disk stores the bytes.

### The `snapshots` table, and why aggregation is not enough

`session_classification_snapshots` stores the *distribution* of word classifications at the end of every
session. It is denormalised on purpose: classification is a mutable field on `vocabulary_items`, so
"what did my progress look like three weeks ago?" is unanswerable from current state. Writing a snapshot
at each session end is the only way to draw the classification-over-time chart honestly.

---

## 6. Key runtime flows

### 6.1 A conversation turn (voice input → spoken reply)

```mermaid
sequenceDiagram
    autonumber
    actor U as Learner
    participant FE as React · Chat.tsx
    participant REC as useRecorder
    participant AUD as /api/audio/transcribe
    participant FF as ffmpeg
    participant W as faster-whisper
    participant CH as POST /api/chat/:id/message
    participant DB as SQLite
    participant E as ConversationEngine
    participant O as LLM provider (Ollama by default)
    participant P as Piper

    U->>FE: tap record
    FE->>REC: startRecording
    REC->>REC: MediaRecorder, audio/webm with opus codec
    U->>FE: tap stop
    REC-->>FE: Blob
    FE->>AUD: POST multipart + language hint
    AUD->>FF: subprocess → 16kHz mono PCM WAV
    FF-->>AUD: temp wav path
    AUD->>W: run_in_executor(transcribe)
    Note over W: CUDA attempted first;<br/>on any cuda/cublas/cudnn error<br/>the model reloads on CPU and retries
    W-->>AUD: text + detected_language
    AUD-->>FE: {text}
    Note over AUD: temp wav deleted in finally

    FE->>CH: POST {content, input_source:"voice"}
    activate CH
    CH->>DB: save user message
    CH-->>FE: SSE user_message_saved
    CH->>DB: load full history
    CH->>E: run_in_executor(stream_turn, TurnRequest)
    E->>O: reply(pending turns) on the live session, or rebuild it from history
    O-->>E: tokens
    E-->>CH: tokens
    loop each token
        CH-->>FE: SSE data: {token}
    end
    CH->>DB: save assistant message
    CH->>E: acknowledge(saved message id)
    CH->>P: run_in_executor(synthesize) — fire and forget
    CH-->>FE: SSE data: {done, message_id}
    deactivate CH
    P->>DB: set tts_audio_path
    FE->>FE: audio element src = /api/audio/tts/:message_id
    U->>FE: optional: replay at 0.6× playbackRate
```

Points worth internalising:

- **Every message is persisted the instant it exists** (FR-024). The user message is written *before* the
  LLM is called, so a crash mid-generation loses at most the AI's half of one turn. An attempt in guided
  practice is saved at once too, but outside the transcript until it joins (see *Guided practice* below).
- **Saved history is the source of truth; a session is only a cache of it.** Every turn hands the engine
  the whole saved history. The engine reuses the conversation's live session only while the session's
  turns line up with that history, and rebuilds it otherwise (see *Conversation sessions* below).
- **TTS is fire-and-forget.** `loop.run_in_executor(None, _synthesize)` is launched without `await`, so the
  `done` event reaches the browser immediately. The frontend then requests `/api/audio/tts/{id}`, which
  serves the cached file if synthesis finished or synthesises on demand if it did not. The endpoint is
  idempotent, which is what makes the race harmless. The worker thread opens storage of its own to save the
  path, because the request's is closed by then.
- **Slow replay is a client-side `playbackRate`, never a re-synthesis.** Research Decision 2: Piper has no
  speed parameter, and server-side time-stretching would burn CPU for a trivial UX affordance.
- **SSE over WebSocket**, and `fetch` + `ReadableStream` over `EventSource`. Turn-taking is strictly
  unidirectional, so WebSocket bidirectionality is wasted complexity; `EventSource` was rejected because
  it cannot send a POST body and the conversation history has to go up with the request.

> **Accepted decision — batched tokens, streamed transport.** `chat.py` runs
> `await loop.run_in_executor(None, turn.collect)`, where `collect` does
> `list(engine.stream_turn(...))`. That materialises the whole response before the first SSE frame, then
> replays the tokens instantly, so the "typing" effect is cosmetic rather than real. This is a deliberate
> trade: bridging a sync generator running in an executor thread to an async generator needs a queue and
> its own cancellation handling, and on a local model the whole response arrives in a couple of seconds
> anyway. The transport, the client parser, and `LLMProvider.chat_stream` all support true incremental
> streaming already, so this stays a one-function change whenever the latency starts to matter.
> Conversation sessions (004) change where the tokens come from, not how they reach the screen: delivery
> is still batched, by the learner's decision.
>
> **Podcast lines (011) stream for real.** A configured episode's host line is written through
> `ConversationEngine.stream_live` (`run_turn_live`), bridged to the event loop by `iterate_in_thread`,
> cut into sentences as the tokens arrive, and spoken sentence by sentence: the first sentence plays while
> the rest is still being written. Ordinary roleplay turns keep the batched delivery above.
>
> **Guided replies and redos (012) stream for real too**, token by token, through the same `stream_live`
> (`relay_live_reply`). A client that leaves stops the model at once, and a reply that failed part-way is
> not saved.

#### Conversation sessions

Feature 004 keeps each conversation's language model "warm" between turns. Roleplay turns, the opening
line, and expression-helper turns all go through one `ConversationEngine`
(`app/services/conversation/`), which owns "produce the next reply for this conversation". Routers hand
it a `TurnRequest` — the key, the standing system prompt, the saved history, and any per-turn guidance —
and relay the tokens. They never build message lists or touch a provider directly, so adding a provider
changes no router.

- **The pool.** A `ConversationSessionPool`, one per process, holds at most **3** live sessions (LRU) and
  closes any session idle for **30 minutes**. Expiry is checked on every access, and a lifespan task
  (`run_session_reaper`) sweeps every **60 s**, so an untouched app holds no idle processes. Completing a
  conversation closes its session, and shutdown closes them all, so no `claude` process outlives the
  backend.
- **Source of truth.** A session records the saved ids of the turns it has taken in. A turn reuses the
  session only when those ids are a prefix of the saved history and every remaining turn is the
  learner's (a Strict-mode pause plus its retry arrive together). A different provider, model, effort,
  or standing prompt, a deleted or reordered message, or a reply that was never saved all force a
  rebuild from history. The reuse/rebuild decision is the pure function `plan_session_use()`.
- **One reply per rebuild.** Rebuilding costs exactly the reply the learner is waiting for, however long
  the history (FR-S05).
- **Locking and retries.** A per-conversation lock is held for the whole turn, so turns of one
  conversation never interleave while different conversations run side by side. A session-level
  failure (a process that died, unreadable output, a timeout) closes the session and retries once on a
  rebuilt one; an account-level failure (not signed in, usage limit, unknown model) is reported at once.
  Each attempt's reply is collected in full before it is returned (delivery is batched anyway), so a
  process that dies partway through a reply is retried too, and the retry replaces the partial text
  instead of splicing onto it. A live reply (`stream_live`) is retried only before its first token; a later
  failure ends the turn, and the next one rebuilds from history.
- **Ollama.** Its chat API is stateless, so an Ollama session keeps the turns in memory and resends them.
  What it buys is `keep_alive`: while any conversation session holds a model, every request for that
  model, one-shot learning-tool calls included, keeps it loaded for the idle TTL. That removes the
  4–49 s reload a learner used to pay after five quiet minutes. Ollama resets a model's unload timer on
  every request, so a one-shot call without the keep-alive would undo it. When the model's last session
  closes, an empty preload with no `keep_alive` hands it back to Ollama's own policy
  (`services/llm/ollama_residency.py`). Per-turn guidance (Gentle mode's recast instruction) is
  appended to the system prompt for that call only, byte-identical to before.
- **Claude.** A Claude session is one long-lived `claude -p --input-format stream-json` process per
  conversation. Each turn writes one line to stdin and reads until that turn's result, so earlier turns
  are never re-processed (later turns drop from 1.5–2.4 s to 0.7–0.8 s). Guidance travels inside the
  turn's own message as a `<turn_guidance>` block that the standing prompt scopes to that reply. Its
  stderr goes to `~/.open-language/claude-logs/`, never to the empty working directory.
- **Warm-up.** Opening an existing conversation calls `POST /api/chat/{id}/session`, which builds the
  session in the background (an empty Ollama preload, or a Claude process waiting on stdin) without
  generating anything. The call is fire-and-forget: the first real turn reports any problem.

### 6.2 Prompt construction

The roleplay and learning-tool prompts live in one module, `app/prompts/templates.py`, as pure
string-building functions with no I/O. Each later domain keeps its own prompts the same way
(`podcasts/prompts.py`, `guided_practice/prompts.py` and `check_prompt.py`, and so on).
That makes them unit-testable (`tests/unit/prompts/test_templates.py`) and keeps prompt engineering out of
the routers.

```mermaid
flowchart LR
    subgraph inputs["Runtime inputs"]
        SC["scenario title +<br/>description +<br/>ai_context_prompt"]
        CP["custom_prompt<br/>if user-authored"]
        LG["target_language<br/>native_language"]
        H["message history"]
    end

    subgraph templates["prompts/templates.py"]
        T1["build_roleplay_system_prompt"]
        T2["build_grammar_prompt"]
        T3["build_translation_prompt"]
        T4["build_phrasing_prompt"]
        T5["build_word_lookup_prompt"]
        T6["build_suggestion_prompt"]
        T7["build_helper_system_prompt"]
        T8["build_custom_title_prompt"]
    end

    SC --> T1
    CP --> T1
    LG --> T1 & T2 & T3 & T4 & T5 & T6 & T7
    H --> T6
    templates --> OLLAMA["OllamaLLMProvider"]
```

Two prompt-design decisions carry real product weight:

- **Language enforcement is done in the prompt, not with a language-detection library.** The role-play
  system prompt opens with an emphatic `CRITICAL LANGUAGE RULE` block forbidding *any* native-language
  token. This directly implements FR-009 and its clarification: redirect only when the learner's *entire*
  message is in the wrong language, never for isolated loanwords. A detection library would have to
  re-implement that nuance; the model already understands it.
- **The helper and the suggestion prompts explicitly forbid continuing the role-play.** These features run
  on the same model and the same conversation text, so without `Do NOT continue any roleplay` the model
  drifts back into character and answers as the ticket agent instead of as a tutor.

#### Conversation level (feature 005)

The learner-wide **conversation level** (Beginner ≈ A1, Elementary ≈ A2, Intermediate ≈ B1, Natural) caps
how complex the target-language text is. It lives in its own domain module,
`app/conversation_levels/`, which owns no tables and no router and exports exactly six names:
`ConversationLevel`, `DEFAULT_CONVERSATION_LEVEL`, `LEVEL_CATALOG`, `with_partner_speech_rules`,
`with_learner_text_rules` and, since 011, `with_sentence_rules`. Every limit (sentences per reply, words per sentence, tenses, vocabulary band,
idioms, questions) is a named field of one `SpeechLimits` value in the catalogue.

- **Composition, not modification.** `templates.py` is untouched. The routers wrap its output:
  `with_partner_speech_rules(build_roleplay_system_prompt(...), level)` for the roleplay standing prompt
  (opening, message and warm-up alike), and `with_learner_text_rules(...)` around the suggestion,
  phrasing and helper prompts. The rules block is appended *after* the prompt, so the
  `CRITICAL LANGUAGE RULE` stays first. Grammar, translation and word lookup are native-language output
  and are never wrapped.
- **Natural is byte-identical to before.** Natural has no limits (`limits=None`), and both renderers then
  return the prompt unchanged, so existing learners see exactly the pre-005 behaviour. A unit test pins it.
- **A level change needs no engine code.** The level is part of the standing prompt, and the session
  fingerprint already includes a digest of that prompt, so the next roleplay or helper turn after a change
  rebuilds its session from saved history (see *Conversation sessions* above). A reply already streaming
  finishes at the level it started with.
- **Phrasings are cached per level.** `learning_tool_results.input_selection` for an alternative phrasing
  is the bare message content at Natural (so rows written before 005 stay valid) and
  `"[level:<id>] <content>"` otherwise. No schema change.
- **Two controls, one setting.** Settings has a radio group; the chat header has a compact `<select>` that
  saves on change with a level-only `PUT /api/settings`, which skips the provider availability check.

#### Practice languages (feature 006)

The learner practises **Spanish** (the default) or **German**, one learner-wide setting stored in the
existing `app_settings.target_language`. The catalogue lives in its own domain module,
`app/practice_languages/`, which owns no tables and no router and is the only place a language code
becomes a name or a default voice. It exports eight names: `PracticeLanguage`, `PRACTICE_LANGUAGES`,
`DEFAULT_PRACTICE_LANGUAGE`, `UnknownLanguage`, `language_name`, `ConversationLanguages`, `voice_for` and
`voice_unavailable_message`. Adding a language is a catalogue entry, its `VoiceInfo` entries and its
`run.sh` keys; a unit test fails if a catalogue voice is missing from `run.sh`, and another fails if any
other file hard-codes `"es"` or `"de"`.

- **A conversation keeps its language.** `conversations.target_language` is stamped at creation and never
  changes. Every aid resolves its language on the server from the conversation it belongs to (roleplay,
  suggestions, corrections, the helper by `conversation_id`, and the four learning tools by `message_id`),
  so the client sends no language and a switch never changes an existing conversation. A saved word takes
  its source conversation's language.
- **Codes are stored; names reach prompts.** `ConversationLanguages.of(code, native)` turns `de` into
  "German". Before 006, prompts literally said "write EXCLUSIVELY in es"; `templates.py` is still untouched,
  only its arguments changed.
- **Speech follows the text, never the setting.** `SpeechForLanguage` (built only in
  `services/factory.py`, the one place Piper is named) resolves the learner's voice for a language from
  the `voice_choices` table (one row per language they chose for; none means the default), checks the
  files through `VoiceInstallation`, and builds the provider. A missing voice raises `VoiceUnavailable`, a
  plain 503 with what to do; another language's voice is never used instead (FR-018). Chat, message audio
  and flashcard word audio all go through it.
- **Flashcards take an explicit `language`.** `decks` and `practice_sessions` gained `target_language`
  (existing rows read Spanish); card results and snapshots get theirs by join. Every flashcard collection
  endpoint requires `?language=`, a session finishes in its own language, and the frontend keys each query
  by the language, so a switch never shows the other language's cached data.

#### Podcasts (feature 007)

A podcast episode is **a conversation with a podcast extension**: a `conversations` row (scenario id
`podcast`, the show's title as its title) whose messages are the transcript, plus four podcast-owned
tables (`podcast_episodes`, `podcast_hosts`, `podcast_host_lines`, `podcast_preferences`). Everything
roleplay already does for a message (audio, learning tools, saved words, corrections, Past Chats, the
Summary) therefore works on an episode with no change. The package root, `app/podcasts/__init__.py`, is
the only import surface outside the package besides `services/factory.py`; a unit test enforces it
(`tests/unit/test_module_boundaries.py`).

- **The code chooses the speaker; the model writes the line.** `TurnPolicy` (`services/turn_policy.py`) is
  a pure function of the episode's stored facts and a seeded random source. It decides who speaks next,
  the line's intent (`open`, `greet`, `discuss`, `wrap_up`, `sign_off`) and whether the line invites the
  learner: a run cap per host, the addressed host answers, a balancing gap, a hand-over, then weighted
  chance, with an invitation deadline for Panel and a wrap-up at the length's target. The model is never
  asked who should talk, so turn-taking (SC-002) does not depend on how well a small model follows
  instructions.
- **One standing prompt, one cue per line.** `prompts.py` builds the show, the hosts (name, role,
  personality, angle) and the line rules once per episode, and the level's rules through the same
  `with_partner_speech_rules()` roleplay uses. Each line is asked for with a short cue — a **user turn**
  marked `[Producer note, not part of the show]` naming the next host and the intent. Cues are
  re-rendered from stored facts (`c{position}` turn ids), never stored as messages; lines are `p{message id}`.
- **Lines go through the conversation engine** (`SessionKind.PODCAST`), so Ollama stays loaded and a
  Claude process stays alive between lines, exactly as for roleplay. Saved lines are the source of truth:
  a rebuilt session replays them with their cues.
- **One speaker per line.** `LineSanitiser` cuts a line where it starts speaking for another host or the
  learner (a name or role label, the language's guest labels) and records `was_trimmed`. A trimmed line
  ends the session, so the next line is written from the stored, clean history.
- **Hosts are cast by code** (`services/casting.py`). Names come from the practice language's name bank
  for the gender of the host's voice (`practice_languages.host_names_for`), voices from the installed
  voices of that language, personalities from the catalogue. A ready-made show's names are stable (a hash
  of the show and slot); generated shows and Shuffle draw at random. Two hosts never share a name or a
  personality, and share a voice only when the language has one installed voice, with a notice.
- **Per-host voices through a seam.** The audio router asks a `MessageVoiceLookup` (`services/tts/base.py`)
  which voice a message has; the factory's `PodcastMessageVoices` answers with the host's voice for host
  lines and `None` otherwise. `SpeechForLanguage.provider_for_voice` speaks in that voice only; a missing
  voice is the plain 503 naming the host, never another voice. The audio router imports nothing from
  `app.podcasts`.
- **Generated shows are drafts.** `ShowGenerator` makes one structured call (suitability, title, premise,
  topic, learner role, each host's personality and angle) and casts the hosts itself. Surprise me builds
  the idea in code (`services/surprise.py`): an interest two presses in three when the learner has some,
  otherwise one of 40 topics, plus one of 12 angles, never one of the last ten pairs. Nothing is stored
  until an episode starts.
- **One line at a time.** Every line-producing action (`next`, `message`, `pass`, `end`) is SSE and takes
  the conversation's lock (`TurnLocks`, process-wide, shared with the chat router since 012) before checking
  the turn state; a second action is a plain 409.

#### Recurring shows (feature 010)

A show can be a **series**: the same two hosts, episode after episode, in one practice language,
remembering the topics covered and what the learner shared. The quick **one-off** episode is 007's,
unchanged. All of it lives inside `app/podcasts/`; the package root is unchanged.

- **A series sits beside episodes, not inside them.** Five additive tables: `podcast_shows` (a show the
  learner has state for: a ready-made template id, or a learner-made show's content), `podcast_series`
  (one per show and language), `podcast_series_hosts` (both slots, always), `podcast_series_episodes`
  (the link that makes an episode part of a series) and `podcast_series_memories`. Starting a series
  episode copies the series' hosts into the episode's `podcast_hosts`, exactly as 007 copies a draft's,
  so the whole episode pipeline runs unchanged. One-off and pre-010 episodes simply have no link row.
  Start over deletes the series row and the cascade does the rest; the episodes stay in Past Chats.
- **The series' hosts are checked, never trusted.** `SeriesService.prepare` (`services/series.py`) creates
  the series from episode 1's draft (after any Shuffle). A later episode must arrive with the series'
  hosts or it is refused with a plain 409; the only way to change one is **Recast…**, a confirmed
  server action (`HostCaster.recast` with an optional chosen personality). A recast host is introduced
  as new in the next episode.
- **Memory reaches the model as a snapshot taken at the start.** Each link row stores a `SeriesSnapshot`
  (episode number, topics covered, what the learner said, new hosts). The standing prompt's series
  section and the series `open`/`greet` cues are rendered from it only, so a resumed episode keeps its
  fingerprint and its cue history byte for byte. A one-off's prompt and cues are pinned to 007's by a
  golden test (`tests/unit/podcasts/test_one_off_golden.py`).
- **Memory is written in the background.** `SeriesMemoryKeeper` (`services/series_memory.py`) reads each
  series episode's unread lines (after `remembered_up_to_message_id`) in chunks of 6,000 characters,
  one structured call per chunk, and keeps learner points only from chunks with learner lines (so a
  Listen episode adds topics only). It runs after a series sign-off (`EpisodeTurns` reports through the
  one-method `EpisodeEndings`, wired in the factory; the turn code never imports the keeper) and when
  the setup screen opens a series (`POST /series/{id}/memory`, 202). `MemoryCatchUps` runs one catch-up
  per series at a time, process-wide, on a one-thread executor; it holds no keeper or provider, so each
  catch-up runs on the provider selected by the request that started it (Principle VI).
- **Memory stays bounded.** At most 10 topics and 8 learner points, each ≤ 160 characters, and ≤ 1,200
  characters of point text in all, pruned newest-wins in the write's transaction. The renderer lists
  every stored point, and a unit test bounds the series section at 1,800 characters; a 200-sequence
  property test checks the caps against a reference model.
- **Start waits for memory, visibly.** When a series' memory is not up to date, Start shows "Hugo and Inés
  are catching up on episode N" and calls `?wait=true` (up to 30 s, in FastAPI's thread pool), then
  starts on its own; a failure or timeout offers Try again or Start without it. `POST /episodes` itself
  never calls the model.
- **My shows and Find a new show.** `ShowShelf` (`services/library.py`) lists shows with the hosts they
  open with: the series' hosts once there is one, the card's (or a stable stand-in cast for a kept
  learner-made show) before. `my_shows` holds the favourites, the series in this language and the played
  learner-made shows. `ShowDiscovery` (`services/discovery.py`) draws five seeds in code (three from the
  learner's interests when there are some), asks for one show per seed in one structured call, drops
  unsuitable, unreadable and duplicate titles, and makes at most one top-up call. Nothing is stored
  until a suggestion is favourited or played.
- **Composition root.** `services/factory.py` is the only outside importer of `series_storage`,
  `sqlite_series_storage`, `series_memory` and `episode_endings` (`tests/unit/test_module_boundaries.py`).

#### Configurable shows (feature 011)

A new episode talks like a podcast: longer host lines, a few invitations, one subject, a sign-off after
the learner's last thought. Episodes from before 011 keep 007/010's behaviour byte for byte. Everything
stays inside `app/podcasts/`; the package root is unchanged.

- **Host talk is a strategy.** `HostTalk` (`services/host_talk.py`) owns everything that differs between
  old and new episodes: the invitation level of a line (`ask`), the line rules, the level's speech rules,
  each cue's instruction and closing, and how a stored line is replayed. `LegacyTalk` is a pure move of
  007/010's text, pinned by the one-off golden and the 010 series prompt tests. `ConfiguredTalk` reads
  the episode's `EpisodeSettings` (style, host line length, how often the learner is asked, role,
  today's subject). `host_talk_for(settings)` is the only place a settings row becomes behaviour: an
  episode with no `podcast_episode_settings` row is legacy.
- **Line kinds and invitation hazards.** Configured episodes ask for `react`, `explain`, `story`,
  `answer` and `follow_up` lines instead of `discuss`, weighted by the style, each with a brief or a full
  sentence count from the host line length. `TurnPolicy` decides each line's `Ask` level: `required` at
  the invitation deadline or with Often, `allowed` from a per-line hazard, `none` otherwise, and `never`
  for a two-host opening and greeting. An answer owed to the learner is given before the wrap-up.
- **Addressing (research R19).** Every configured line ends with an address tag, `[@Name]` or `[@all]`,
  which `LineAddress` (`services/line_address.py`) reads and strips; a line without one falls back to a
  question mark and the names in its last sentence. The addressee decides whether the line invites the
  learner (`talk.invitation(ask, addressee)`) and who speaks next (a host addressed by the other host
  answers). This reverses 007 R2's "never parse the model's text" for configured episodes only; legacy
  episodes still invite exactly when the policy says.
- **Sentence streaming.** `LineWriter` splits the reply with `SentenceSplitter`, checks each sentence with
  `StreamingSanitiser` (a cut stops the line), and hands it to `SpokenParts`, which synthesises it on a
  worker thread. The client gets `line_started`, one `line_part` per sentence with its audio URL
  (`GET /episodes/{id}/parts/{stream_id}/{index}`), then the usual `line` with the assembled WAV. An error
  after a part ends the session and reports the lost `stream_id`.
- **Today's subject, Suggest subjects and the sign-off (R20, R21).** The opening names one subject: the
  learner's (checked at Start by `SubjectCheck`, one structured call) or one the host chooses. Suggest
  subjects (`POST /subject-suggestions`, `SubjectSuggester`) proposes three, skipping the series' covered
  topics and those already shown. After the wrap-up asks for a last thought, the next host line signs off,
  so a new episode ends by itself; 007's run-until-End stays for legacy episodes.
- **Series settings and scopes.** A series keeps usual settings (`podcast_series_settings`,
  `SeriesSettings`): episode 1's choices, then any setting a later Start names in `from_now_on`, upserted
  with the series link in the episode's transaction. The setup asks once per changed setting whether it is
  for this episode or later ones too, and marks its legend. **Use the show's standard settings**
  (`DELETE /series/{id}/settings`) returns to One host, Medium, Balanced, Medium lines, Sometimes.
- **Guests and the missed-by marks (R10–R12).** `POST /series/{id}/guest` casts a guest
  (`HostCaster.cast_guest`) without storing anything; a Start with `guest` seats them in one chair. The
  snapshot gains `guest_slot` and `away_host_name`; the regular host is "away today", the guest knows no
  earlier episode, and a One host series turned Panel for one episode gets the show's expert. Each
  remembered point carries the episode it came from; `hosts_present` tells who was in it, and a point is
  rendered `[Name was away for this]` for each host here today who missed it, with one rule. A never-heard
  second host joining from now on is introduced as new and has missed every earlier point.
- **Local context.** Ollama models up to 10 GB on disk ask for an 8,192-token context on every request
  (`OllamaContextWindow`, `services/llm/ollama_context.py`; `ollama_small_model_max_gb` and
  `ollama_small_model_context`); larger models keep Ollama's default, which would not fit beside them.
- **Composition root.** `services/factory.py` is the only outside importer of `spoken_parts`,
  `subject_check` and `subject_suggestions` (`tests/unit/test_module_boundaries.py`).

#### Conversation summary (feature 007)

`app/conversation_summary/` serves `GET /api/conversations/{id}/summary` for roleplay and podcasts alike.

- **Both languages in one call.** `chat_json` returns up to five points, each a pair
  `{conversation_language, english}`, so the two versions describe the same points by construction and
  switching language needs no second request. `app_settings.summary_language` remembers which one the
  learner reads.
- **Grounded in the transcript.** The prompt holds only the saved lines, labelled by speaker. Labels come
  through `SpeakerNames.names_for(conversation_id)`, a consumer interface the factory implements with the
  podcast host names; `None` means a roleplay ("Learner" and "Partner"). Neither module imports the other.
- **Folding and caching.** Transcripts are folded in chunks of about 6,000 characters, each step carrying
  the previous English points forward, so no call outgrows a small context. The latest summary is stored
  (`conversation_summaries`) with the last message id and level it covers; with no new line and the same
  level it is returned at once, and with new lines only those are folded in. After a redo (012) the stored
  summary may name a message that is gone; it is then ignored and written again from the lines that remain.
- **Isolated from the conversation.** The summary uses the stateless `StructuredLLMProvider`, never the
  conversation's session, and reads saved lines only; fewer than two lines is `too_early`, with no model
  call.

#### Shared turn mechanics: `conversation_turns` (feature 007)

The learner-turn and reply-relay mechanics that `routers/chat.py` kept private moved to
`app/conversation_turns/` (`relay.py`, `learner.py`, `corrections.py`, `speech.py`), so the chat router
and the podcast episode turns share them instead of copying them. Both import these names from the package
root. Feature 012 added `turn_locks.py`, moved from the podcasts, and the live relay for roleplay replies.

#### Reviewed speech and redo (feature 012)

Speech waits in the message box, where the learner can correct it before sending, and the latest thing said
can be replaced. The box itself belongs to the client; this is the server's part.

- **Reviewed text is what the learner meant.** A message sent with `is_reviewed` keeps its
  `transcription_confidence` but is stored with `is_low_confidence = false`. Corrections read only that flag,
  so they judge reviewed speech like typed text, with no change in their code.
  `app_settings.review_before_sending` (on by default) lets the learner send speech at once instead.
- **Insert first, delete second, in one transaction.** `replace_latest_exchange` inserts the new message and
  then deletes the old one and everything after it (`services/storage/exchanges.py`, which never commits
  itself; roleplay and guided practice each call it inside a transaction of their own). The flushed insert
  takes SQLite's write lock, so the two checks after it, that the chat is active and that this is still the
  learner's latest message, cannot be overtaken.
- **So a message id is never used twice.** `messages.id` has no AUTOINCREMENT, and SQLite hands out the
  highest id plus one. Deleting first would give the withdrawn message's id to its replacement, and with it
  the old audio, the old Summary and a session that still looks up to date. Since the new row is already
  there, the highest id always stays.
- **What goes with the exchange.** Correction notes and learning-tool results go by `CASCADE`; the Summary is
  ignored and rewritten; the live session no longer matches the saved history and is rebuilt; saved words stay.
  The Strict pause goes back to what it was before the message: `correction_pause_before` holds that
  snapshot for each message sent in roleplay or an episode.
- **Withdrawn speech is deleted, whoever finishes last.** The redo deletes `<id>.wav` after its commit
  (`discard_speech`), only in the configured folder and never by the path in the row, because a copied
  database still names the original's files. A voice that finishes later finds its message gone and deletes
  its own file (`keep_speech`). The audio route reads the file into memory before it answers, so a redo in
  between cannot break the response.
- **One streamed reply at a time.** `/message` and `/reply` take the conversation's lock from `TurnLocks`; a
  second request is a plain 409, never queued. The lock is released when the stream ends or the client
  leaves. `/open` takes no lock. A reply to a redo or in guided practice is saved only while the message it
  answers is still the last one; otherwise the client gets `is_superseded`.

#### Guided practice (feature 012)

A guided conversation is a roleplay in which the app tells the learner, in their native language, what they
want to say next, and they work out how to say it. `app/guided_practice/` owns the goals, hints, attempts and
checks. The partner is roleplay's own and never sees a goal or an attempt.

- **Public surface.** The package root exports only `router` (`/api/guided/{conversation_id}`: the state,
  `resume`, `goal`, `goal/swap`, hints, the phrase's speech, and an attempt's send, `check`, `continue` and
  delete). Every one of these except the speech answers with the whole state. Only
  `services/factory.py`, and `database.py` for the tables, import from inside the package
  (`tests/unit/test_module_boundaries.py`). The partner's lines come from the chat router:
  `/chat/{id}/open`, then `/chat/{id}/reply` once an attempt has joined. `/chat/{id}/message` refuses a
  guided conversation.
- **Three tables.** `conversations.is_guided` marks the conversation.

  | Table | Holds |
  |---|---|
  | `guided_goals` | Each goal with its two or three details, its status (`current`, `met`, `continued`, `swapped`, `withdrawn`), the level it was written for, its hints and how many are open, the partner line it follows and the message that answered it. A partial unique index allows one `current` goal per conversation |
  | `guided_attempts` | The one attempt that has not joined the conversation, at most one row per conversation: its text, its check and what was missing |
  | `guided_sessions` | Two counters per conversation, `state_number` and `round` |

- **The server says what comes next.** `next_step` (`services/state.py`, pure) is worked out from saved rows
  each time: `open`, `goal`, `answer`, `check`, `decide`, `reply` or `none`. Nothing about the state is kept
  in memory, so a reload, a second tab or a restart finds the chat where it was. `GET` changes nothing;
  `POST …/resume`, for a page that opens, first drops a redo that was not completed.
- **An attempt is not a message until it joins.** It is checked first. If the meaning came across, or the
  learner chooses Continue, one transaction saves the message, removes the attempt, sets the goal to `met` or
  `continued` and, in a redo, withdraws the old exchange. Past Chats, the Summary and the partner therefore
  never see an attempt that failed. Corrections do not run in guided practice.
- **Conditional writes instead of a lock.** No lock is held while a model works on a check, goal, swap or
  hint, so Cancel, End Chat and a reload never wait for one. Each result is saved by one write that first
  asks whether it is still wanted, and is thrown away if not:

  | Value | What it settles |
  |---|---|
  | `attempt_id` | Which attempt a check belongs to. The client makes it, so it can recognise its own send after a lost connection |
  | `check_number` | Which check of that attempt. Retry raises it, so a slow first check cannot decide the second |
  | `round` | Raised by `resume`, by every Cancel or Try again, and by a swap that is saved. An attempt or swap from an earlier round is refused, also when a Cancel overtakes its own send, or when the learner has not yet seen the goal that a swap brought |
  | `state_number` | Raised by the first statement of every guided write. That statement takes SQLite's write lock, so the conditions read after it hold until the commit. Clients use the number to ignore an older answer |

- **The same thing is made once.** `OncePerKey` lets one request work on a given goal, swap or set of hints
  while others for the same one wait and then read the saved result. Different keys never wait for each other.
- **Goals are written by the model and checked by code.** One structured call returns the goal and its
  details, and `goal_rules.py` (pure) refuses a goal that does not start with a verb such as Say or Ask,
  has fewer than two details found in its own text, holds words of the practice language, or repeats an
  earlier goal (the same kind of question, and 60% of the telling words shared). At Beginner a goal must be
  sayable in one short sentence, so it is also refused if it has more than 18 words or joins a statement and
  a question ("Say that…, and ask…"); a short opening such as "Say hello, and ask for…" is allowed. Two
  details mean that one word can never be enough. The model gets one rewrite, told which rule it broke; after
  that the learner gets a 502 and Retry. The prompt asks for a farewell with a detail, or a likely new need,
  when the scene ends. The prompts of the other levels are pinned by golden files
  (`tests/unit/guided_practice/golden/`).
- **Hints are made together and opened one by one.** The first press makes a phrase and its key words in one
  call, at the goal's stored level. `hint_rules.py` keeps two or three words that the phrase really uses and
  cuts the sentence start from it, never more than half. The prompt asks for one sentence at
  Beginner, but code does not check it: a second sentence costs the learner less than the wait for another
  call. Only opened hints are sent to the client. The
  phrase is read aloud through `SpeechForLanguage`, from a file named by a hash of voice and phrase.
- **The check asks about each part of the goal.** `StructuredMeaningCheck` asks one yes or no for each
  detail, one for the language and, when the goal's first words are a question, a yes or a no (`goal_act.py`,
  pure), one for that too. Only a clear no counts as one: a missing key, or doubt, means accepted.
  An unreadable answer or a provider error is a failed check with Retry, never a miss. Because the answers
  are tied to details, code writes the feedback and marks the missing words in the goal; the
  checking model's own wording never reaches the learner.
- **The check gets a provider copy of its own.** `get_meaning_check_llm` builds the selected provider with
  temperature 0 and a 30-second limit (`guided_check_timeout_seconds`). Claude Code has no temperature
  option, so there only the limit applies. The attempt's row stores the same deadline: a `checking` row past
  it reads as `failed`, also after a restart, and a later result is thrown away.

### 6.3 Corrective feedback: one seam, three modes

Feature 003 adds grammar correction during practice. The learner picks a mode in Settings —
**Off**, **Gentle**, or **Strict** — and it applies to every conversation from their next message on.

The whole feature hangs off a single decision object. `CorrectionStrategy.plan_turn(context)` returns a
frozen `TurnPlan`, and the chat router acts on that plan **identically regardless of which strategy
produced it**:

```text
TurnPlan(
    feedback: tuple[FeedbackDraft, ...]   # notes to persist, 0..2
    generate_reply: bool                  # False only for a flagged Strict turn
    reply_prompt_suffix: str | None       # the Gentle recast instruction
)
```

`build_correction_strategy(mode, evaluator, storage)` in `app/corrections/__init__.py` is the **only**
place in the codebase where a mode string becomes behaviour. No router, service, or component branches
on the mode again. An unrecognised stored value falls back to Off, so a bad row can never stop a
conversation working.

| Mode | Evaluator call | Reply generated? | What the learner sees |
|---|---|---|---|
| Off | none | yes | nothing new — byte-identical to the pre-feature stream |
| Gentle | yes | yes, same turn | the character restates the corrected form in its own words |
| Strict | yes | **no**, when a mistake is found | a correction note, and the scenario waits for a retry |

**Why evaluate before generating.** FR-016 forbids a character reply for a flagged Strict turn "whether
shown, withheld, or stored". The decision not to generate must therefore be made *before* any tokens
exist. Gentle reuses the same evaluator so there is one detection path, not two.

**The cost, and how it is paid.** Gentle and Strict run a second LLM call per turn. Three things keep
that honest rather than mysterious: the call is wrapped in `asyncio.wait_for` with a configurable
`correction_timeout_seconds` (8 s default); a `checking` status line appears under the learner's message
so the wait is legible; and the Settings control states plainly that a slow check is skipped so the
conversation continues.

**Failing open is the whole resilience story.** Timeout, `LLMError`, and unparseable model output all
produce the same outcome: an empty plan, an ordinary reply, no error surfaced, a `warning` logged. A
missed correction costs one learning moment; a blocked turn costs the conversation. The SSE stream for a
failed evaluation is asserted to be identical to the Off-mode stream.

```mermaid
flowchart TB
    M["learner message"] --> SAVE["save user message<br/>emit user_message_saved"]
    SAVE --> PLAN{"strategy.plan_turn<br/>under wait_for(8s)"}
    PLAN -->|"timeout / LLMError"| NULL["empty plan<br/>log warning"]
    PLAN -->|"plan"| FB{"feedback?"}
    NULL --> FB
    FB -->|"yes, non-gentle"| EMIT["emit feedback frame"]
    FB -->|"no"| REPLY
    EMIT --> GEN{"generate_reply?"}
    GEN -->|"false"| DONE["done · message_id: null<br/>no assistant row, no TTS"]
    GEN -->|"true"| REPLY["stream reply<br/>+ reply_prompt_suffix"]
    REPLY --> DONE2["done · message_id: N"]

    style NULL fill:#d9770620,stroke:#d97706
    style DONE fill:#0d948820,stroke:#0d9488
```

**Three tables, all owned by the corrections module** (`app/corrections/models.py`), created by
`create_all()` like the flashcard tables:

- **`message_feedback`** — one app note attached to one learner message, discriminated by `kind`
  (`correction` | `repeat_request`). Insert-only: no code path rewrites a row, which is what makes FR-004
  ("changing the mode must not alter feedback already in the transcript") true structurally rather than
  by convention. At most two corrections per message, ordered by `rank`. A redo deletes the message, and
  its notes go with it.
- **`conversation_correction_state`** — the Strict pause, keyed one-to-one on `conversation_id`. Holds
  `consecutive_corrected_attempts` and `awaiting_clarification`. `awaiting_retry` is **derived, never
  stored**, so it cannot disagree with the counters it comes from.
- **`correction_pause_before`** (012) — those two counters as they were before each learner message, so that
  a redo can put the pause back.

**The pause cannot deadlock.** `CorrectionPauseTracker` counts *attempts*, not matching errors. After two
consecutive corrected attempts the next message is answered whatever it contains — including a brand-new
mistake. That makes "the learner can never be trapped" a structural property, not a probabilistic one.

**Correction text can never be spoken.** `GET /audio/tts/{id}` synthesises `messages.content`, and
feedback lives in a separate table with no message id of its own. A flagged Strict turn ends with
`done · message_id: null`, so the client has nothing to request audio for. There is no code path from a
note to Piper.

**Transcription confidence gates the whole thing.** `app/services/stt/confidence.py` aggregates
per-segment Whisper signals into one number: drop segments carrying no speech, force low confidence on a
repetition loop, then take the **token-weighted** mean of `avg_logprob` (it is already a per-token mean,
so token count is the correct weight) and exponentiate. Three states are stored and must not be
collapsed:

| Stored | Meaning | Corrected? |
|---|---|---|
| `NULL` | no confidence information — typed input | **yes**, evaluated normally |
| `0.0` | text present, every segment read as silence | no — hallucination-on-silence |
| `< 0.55` | genuinely unclear speech | no, unless the learner reviewed the text before sending it (012) |

The `NULL` row is load-bearing: typed input has no confidence and must never be gated. The rule is
`confidence is not None and confidence < threshold`, so `NULL` falls through and `0.0` does not. Text sent
with `is_reviewed` is never gated, whatever its confidence. A
confidence supplied alongside `input_source="keyboard"` is ignored and stored as `NULL` — the value is
client-supplied, and this closes the only way it could be misused.

### 6.4 The "no shortcuts" pedagogy, expressed in architecture

Suggested responses and the expression helper are deliberately **read-only**. There is no tap-to-insert,
no copy-to-input, no send button. From FR-020 and FR-023, and from the clarification session:

> *"Neither — suggestions and expression-helper responses are read-only reference text; the user must
> speak or type them manually to reinforce active production."*

This is friction on purpose. Recognition is not production; a learner who taps "send" on a generated
sentence has practised nothing. The expression helper also keeps its own conversation thread
(`_helper_sessions`, keyed by a client-generated session id) so that asking "how do I say X?" never
pollutes the role-play context.

Helper threads live in `HelperSessionStore` ([helper_sessions.py](../backend/app/services/helper_sessions.py)),
injected through `factory.get_helper_sessions()`. They are the one piece of conversational state not in
SQLite — deliberately, because a throwaway "how do I say X?" lookup is not learning history worth keeping.
The store is bounded rather than unbounded: least-recently-used eviction past 50 threads and a 2-hour idle
expiry, so a long-running process cannot accumulate them without limit.

### 6.5 Flashcards: the learning loop

```mermaid
flowchart TB
    A["Chat: learner selects a word,<br/>looks it up, taps Save"] --> B[("vocabulary_items<br/>classification = not_practiced")]
    B --> C["My Words: browse, filter,<br/>search, manually reclassify"]
    C --> D["Configure deck:<br/>mode + algorithm + size"]
    D --> E{"SRS filter"}
    E -->|"Learned and next_due_at in future"| X["excluded"]
    E -->|"otherwise"| F["DeckGenerationService<br/>Strategy pattern"]
    F --> G[("decks + deck_cards")]
    G --> H["Practice session"]
    H --> I["Per card: prompt → attempt →<br/>flip → self-rate"]
    I --> J[("card_results +<br/>flashcard_rating_history")]
    J -->|"more cards"| I
    I --> K["End session"]
    K --> L["SessionService.end_session"]
    L --> M["ClassificationEngine.recalculate<br/>over last 5 ratings per word"]
    M --> N["SpacedRepetitionService<br/>for newly Learned words"]
    N --> O[("classification snapshot")]
    O --> P["Summary: score, streak,<br/>words needing work,<br/>LLM encouragement"]
    P -->|"practise the misses"| Q["missed-deck generated<br/>from this session"]
    Q --> H
    O --> R["Analytics dashboard"]

    style E fill:#d9770620,stroke:#d97706
    style M fill:#0d948820,stroke:#0d9488
```

**Four practice modes**, each testing a different retrieval direction:

| Mode | Prompt shown | What it trains |
|---|---|---|
| `recall` | Target-language word | Comprehension (L2 → L1) |
| `listen` | Audio only, no text | Listening comprehension |
| `produce` | Native-language word | Production (L1 → L2) — the hard direction |
| `fill_blank` | LLM-generated sentence with `___` | Contextual use, not isolated lookup |

`fill_blank` sentences are generated once at deck-build time and stored in `deck_cards.fill_blank_sentence`
via `LlmCacheService`, so a deck is never blocked on the model mid-session.

**Deck generation uses the Strategy pattern** (`deck_generation.py`) — a `_STRATEGIES` registry mapping
algorithm names to objects satisfying an `AlgorithmStrategy` Protocol. This is Open/Closed made concrete:
a new algorithm is a new class plus a registry entry, with no edit to any existing strategy. Unknown
algorithm names fall back to random selection rather than raising, so a stale deck config cannot brick the
screen.

### 6.6 Classification: a pure function with a documented precedence order

`app/flashcards/services/classification.py` has **no I/O at all**. It takes a list of rating strings
(most recent first, max five) plus the current classification, and returns the new classification. That
purity is why it can carry the most intricate business rules in the app while remaining trivially testable.

```mermaid
stateDiagram-v2
    [*] --> NotPracticed: word saved from chat

    NotPracticed --> Learned: 3+ consecutive Knew It
    NotPracticed --> Difficult: 2+ Didn't Know in last 5
    NotPracticed --> AlmostLearned: 3+ of last 5 positive, ≥1 Guessed

    AlmostLearned --> Learned: 3+ consecutive Knew It
    AlmostLearned --> Difficult: 2+ Didn't Know in last 5

    Difficult --> AlmostLearned: 3+ of last 5 positive, ≥1 Guessed
    Difficult --> Learned: 3+ consecutive Knew It

    Learned --> Difficult: most recent is Didn't Know
    Learned --> NotPracticed: no pattern matches

    note right of Learned
        Learned words are hidden from new
        decks until next_due_at passes
    end note
```

Rules are evaluated in strict priority order, and the order itself was a clarification decision:

1. Three consecutive `knew_it` at the head of the window → **Learned**.
   *Clarified: "Streak wins — 3 consecutive Knew Its always promotes to Learned, overriding any Didn't
   Knows in the same window."*
2. Currently Learned and the newest rating is `didnt_know` → **Difficult** (regression).
3. Two or more `didnt_know` in the last five → **Difficult**.
4. At least three of the last five are `guessed` or `knew_it`, with at least one `guessed` →
   **Almost Learned**.
5. Otherwise, hold.

**`manual_override` and why it is temporary.** A learner can force a classification from the word list.
That sets `manual_override = true`, which makes the next recalculation *skip* the word — and then clear
the flag. The override survives exactly one session, after which the automatic system resumes. The
rationale: a manual correction is a one-off nudge, not a permanent opt-out, and a word silently frozen
forever would quietly corrupt the learner's own analytics.

### 6.7 Spaced repetition

`SpacedRepetitionService` advances a word along a fixed ladder of intervals, in days:

```
stage:     1     2     3     4      5      6      7
days:      1     3     7    14     30     60    120
```

| Rating | Effect |
|---|---|
| `knew_it` | advance one stage, capped at 7 |
| `guessed` | hold the current stage |
| `didnt_know` | reset to stage 1 |

*Clarified: "Knew It advances; Guessed Correctly holds the current stage; Didn't Know resets."*

Scheduling applies only to words that have reached **Learned**. Everything below that classification is
still in acquisition and is eligible for every deck. Once Learned, `_filter_srs_eligible()` in the router
removes the word from new decks until `next_due_at` has passed — which is what stops decks from being
clogged with words the learner already owns.

`update_schedule()` takes its storage as a typed `FlashcardStorageProvider` parameter, so a call that
does not match the interface is a type error rather than a runtime surprise — this method previously
passed an argument the interface does not accept and raised `TypeError` whenever a word was promoted to
Learned, because the unit tests covered only the two pure methods and never exercised the persistence
path. `TestUpdateSchedule` now covers it.

---

## 7. Frontend architecture

### Structure

```mermaid
flowchart TB
    M["main.tsx<br/>QueryClientProvider · BrowserRouter · initTheme"]
    M --> APP["App.tsx — route table"]

    APP --> H["/ Home<br/>scenario card, shuffle, start"]
    APP --> C["/chat/:conversationId<br/>the core loop"]
    APP --> HI["/history"]
    APP --> S["/settings"]
    APP --> FW["/flashcards — My Words"]
    APP --> FD["/flashcards/decks"]
    APP --> FP["/flashcards/practice/:sessionId"]
    APP --> FS["/flashcards/summary/:sessionId"]
    APP --> FA["/flashcards/analytics"]

    subgraph hooks["src/hooks — imperative browser APIs, wrapped"]
        HK1["useSSE — fetch + ReadableStream parser"]
        HK2["useRecorder — MediaRecorder"]
        HK3["useAudio — HTMLAudioElement + playbackRate"]
        HK4["useTheme — light/dark/system"]
    end

    subgraph services["src/services — the only fetch callers"]
        SV1["api.ts — chat domain"]
        SV2["flashcardsApi.ts — flashcards domain"]
    end

    C --> hooks
    FP --> hooks
    H & C & HI & S & FW & FD & FP & FS & FA --> services
```

### State: three kinds, three mechanisms

The most important frontend decision is that there is **no global state library** — no Redux, no Zustand.
State is classified by lifetime and each kind gets the cheapest tool that fits:

| Kind | Mechanism | Why |
|---|---|---|
| Server state | TanStack Query (`staleTime: 30s`, `retry: 1`) | Caching, invalidation, and loading states are its whole job. |
| Streaming conversation state | `ConversationProvider` context | Tokens arrive dozens of times per second and mutate the last message in place — Query is the wrong shape for this. |
| Ephemeral session state | `useState` / `useReducer` in the component | Current card index, timer, accumulated ratings. Research Decision 8: *"this is not server state — it lives in the component tree until session end, when it is flushed to the API."* |

The `useSSE` hook holds an `AbortController` so navigating away mid-stream cancels the request cleanly, and
it discriminates `AbortError` from genuine failures so cancelling never surfaces an error banner.

### Design system

All UI work is bound by [docs/design-system.md](design-system.md). The short version — a *warm minimal*
language: warm stone neutrals plus a teal primary, Plus Jakarta Sans, generous line heights for reading.
The rules that get violated most often, and why they exist:

- **Never hardcode a hex colour.** Use the CSS custom-property tokens in `index.css`.
- **Never hardcode `#fff` for text on a primary background** — use `var(--color-text-on-primary)`. In dark
  mode the primary is *light* teal and needs *dark* text; a hardcoded white is invisible.
- **Navigation text uses `--color-text`, not `--color-primary`** — the latter produced a blue-on-dark-blue
  contrast failure in dark mode.
- Cards use `--radius-lg`; shadows use the warm-tinted `--shadow-sm/md/lg`; back links use
  `--color-text-muted`.

Dark mode is driven by a `data-theme` attribute on `<html>`, applied by `initTheme()` before React mounts
so there is no flash of the wrong theme. Three states: `light`, `dark`, and `system` (attribute removed,
`prefers-color-scheme` decides).

**Drop-downs are drawn by the app (010).** A native `<select>`'s open list is drawn by the browser and the
OS, ignores the theme, and cannot be inspected by Playwright. Every drop-down is therefore
`components/shared/ThemedSelect.tsx`, the WAI-ARIA select-only combobox (keyboard model in
`useListboxNavigation.ts`), styled with tokens only; `e2e/themed-select.spec.ts` checks each one in light,
dark and system-dark for theme colours, 4.5:1 contrast and a distinct focus outline. Confirmations that
lose something use `components/shared/ConfirmDialog.tsx` (an `alertdialog` with a focus trap and focus
return).

---

## 8. Testing strategy

TDD is constitutionally mandatory: **no production code exists before a failing test for it**. The
enforcement is mechanical, not cultural — coverage thresholds fail the build.

```mermaid
flowchart TB
    subgraph BE["Backend — pytest, 345 test functions"]
        B1["tests/unit/<br/>pure logic: classification, SRS,<br/>deck algorithms, prompts, storage"]
        B2["tests/integration/<br/>routers via httpx,<br/>LLM and TTS providers stubbed"]
        B3["tests/contract/service_interfaces/<br/>every ABC has a contract test —<br/>any implementation must satisfy it"]
    end

    subgraph FE["Frontend"]
        F1["Vitest + Testing Library<br/>~153 cases, 90% threshold on<br/>lines/functions/branches/statements"]
        F2["Playwright E2E<br/>~165 cases across 8 spec files<br/>all /api intercepted via page.route"]
    end

    GATE{{"Merge gates:<br/>90% coverage · zero skipped tests ·<br/>ruff + black + eslint clean ·<br/>npm run test:e2e green ·<br/>manual accessibility check on UI changes"}}

    BE --> GATE
    FE --> GATE
```

Two conventions deserve emphasis:

- **Contract tests are the guarantee behind the ABC layer.** `tests/contract/service_interfaces/` tests the
  *interface*, not an implementation. Swapping Ollama for another backend means making the new class pass
  `test_llm_provider.py` — the contract is executable, not prose. This is Liskov Substitution with teeth.
- **No test touches a real model.** On the frontend, every API call is intercepted with `page.route()`,
  and SSE endpoints are faked with `route.fulfill({ headers: {'Content-Type': 'text/event-stream'}, body })`
  using the helpers in `frontend/e2e/fixtures.ts`. On the backend, the flashcard integration fixtures
  override `get_llm` and `get_tts` with deterministic stubs. Both matter for the same reason: results must
  not depend on whether an Ollama daemon or a Piper voice happens to be installed on the machine running
  the suite, which is the only way this can be a mandatory pre-merge gate.
- **No test touches the learner's data.** `backend/tests/conftest.py` points every run at a temporary folder
  before anything imports the app (012): the database, the speech cache beside it, and Claude's working and log
  folders.

Commands:

```bash
backend/.venv/bin/pytest --cov=app --cov-report=term-missing   # backend, fails under 90%
cd frontend && npm test                                        # Vitest
cd frontend && npm run test:e2e                                # Playwright, starts dev server itself
```

**Python must always run through `backend/.venv/`.** Never `pip install --break-system-packages`,
`--user`, or a bare `pip install` — the system Python enforces PEP 668 and a global install risks the OS
toolchain.

---

## 9. Runtime topology

Development and production differ only in who serves the static assets.

```mermaid
flowchart TB
    subgraph DEV["Development — ./run.sh"]
        D1["Vite dev server :5173<br/>HMR + proxy /api → :8000"]
        D2["Uvicorn :8000 --reload<br/>/api routers only"]
        D3["ollama serve :11434"]
        D1 -->|"proxy"| D2
        D2 --> D3
    end

    subgraph PROD["Production — ./run.sh --prod"]
        P1["npm run build<br/>→ backend/static/"]
        P2["Uvicorn :8000, OPEN_LANGUAGE_MODE=production<br/>/api routers +<br/>BuiltFrontend mount at /"]
        P3["ollama serve :11434"]
        P1 --> P2
        P2 --> P3
    end
```

**Why single-port in production.** Research Decision 4: one origin means no CORS configuration and no
reverse proxy for what is fundamentally a desktop application. `BuiltFrontend` (`app/built_frontend.py`), a
`StaticFiles` subclass, also provides the SPA fallback: a page address such as `/chat/5` returns
`index.html`, so a reload opens the same page and React Router owns client-side routing. `StaticFiles` with
`html=True` does not do that by itself. An unknown `/api` address stays a JSON 404, and so does a missing
file (a name with a dot, or anything under `assets/`), because a script answered with HTML fails in a
confusing way. A wrong method on a real `/api` address also answers 404 here, where development says 405,
because the mount takes it. `index.html` is sent with `Cache-Control: no-cache`, so the browser asks for a newer build
each time. Note the ordering constraint in `main.py`: the catch-all static mount at `/` is registered
**after** every `/api` router, because a mount at `/` would otherwise shadow them.

**Why the mount is gated on mode.** `serve_built_frontend()` mounts `backend/static/` only when
`OPEN_LANGUAGE_MODE=production`, and fails at startup if production mode finds no build. It used to mount
whenever the directory existed, so a development backend served whatever was built last on :8000 next to
the live Vite app on :5173 — a stale frontend that looked current. Development now has exactly one
frontend.

`run.sh` is the single entry point and does real work beyond starting processes: it verifies prerequisites
(Python 3.11+, Node 20+, ffmpeg, espeak-ng, Ollama), creates the venv, installs both dependency trees,
pulls the Ollama model, and downloads Piper voices — deriving each voice's HuggingFace path from its
`lang_REGION-name-quality` name. Logs go to `/tmp/open-language-{backend,frontend,ollama}.log`.

`espeak-ng` is easy to miss: Piper needs it for phonemization, and its absence surfaces as a confusing
runtime TTS failure rather than a startup error — which is exactly why `run.sh` checks for it up front.

### Graceful degradation

Local inference fails in specific, predictable ways, and each has a designed response:

| Failure | Response |
|---|---|
| CUDA libraries missing or broken | `WhisperSTTProvider` catches any error whose text mentions cuda/cublas/cudnn, reloads the model on CPU with `int8`, and retries the same audio. The learner sees slower transcription, not an error. |
| Ollama down | `LLMError` → SSE frame `{"error": "The AI is not responding. Please try again."}`, or a 503 with the same text from a JSON endpoint — plain language, actionable, per Principle IV. |
| Claude not installed, signed out, on an API key, over its usage limit, or unreachable | `ClaudeCodeFailure` carries a message naming the next step (sign in, switch to the local model, …), delivered the same way. The app never falls back to Ollama on its own. |
| The meaning check fails or takes over 30 s (guided practice) | The attempt is kept as `failed`, with Retry, Continue or a new attempt. It is never counted as a miss. |
| The model writes an unusable goal or hint twice (guided practice) | HTTP 502 and Retry. The conversation and the current goal are untouched. |
| Empty or unintelligible audio | HTTP 400 with *"Could not understand audio. Please speak clearly and try again."* Conversation state is untouched. |
| ffmpeg conversion failure | HTTP 422; the temp WAV is removed in a `finally` block regardless. |
| Unhandled exception anywhere | Global handler in `main.py` logs the traceback server-side and returns a generic 500 — internals never leak into the UI. |

---

## 10. Repository map

```
open-language/
├── CLAUDE.md                    Coding rules — read before any change
├── README.md                    Install and run
├── run.sh                       Setup + launch, all modes
├── .env.example                 Deployment config template
│
├── .specify/                    SpecKit framework
│   ├── memory/constitution.md   ← the governing document
│   ├── templates/               spec / plan / tasks / checklist templates
│   └── scripts/bash/            branch setup, agent-context sync
│
├── .claude/commands/            speckit.* slash commands for Claude Code
├── .claude/skills/language-kit/ The language-kit skill (SKILL.md) and kit.sh, its entry point
│
├── specs/                       Per-feature artifacts (the "why" archive)
│   ├── 001-speak-roleplay-chat/
│   ├── 002-vocabulary-flashcards/
│   ├── 003-corrective-feedback-mode/
│   ├── …
│   ├── 007-podcast-mode/
│   ├── 008-language-onboarding-kit/   languages/<code>/: packs, run logs, reports, benchmark results
│   ├── …
│   └── 012-guided-speaking/     data-model.md §6: every state of a guided chat; measurements.md
│
├── docs/
│   ├── design-system.md         Tokens, components, dark mode, a11y
│   └── architecture.md          ← this file
│
├── reference/
│   └── TRANSCRIPTION_INTEGRATION.md   faster-whisper + CUDA notes
│
├── backend/
│   ├── pyproject.toml           Deps, pytest 90% gate, ruff, black, mypy strict
│   ├── .venv/                   The only Python environment to use
│   └── app/
│       ├── main.py              App assembly, router order, static mount
│       ├── built_frontend.py    Production hosting of the built page and its files
│       ├── config.py            pydantic-settings, OPEN_LANGUAGE_ prefix
│       ├── database.py          Engine, WAL + FK pragmas, create_all, migrations
│       ├── models/              SQLAlchemy ORM — chat domain
│       ├── routers/             HTTP transport — chat domain
│       ├── prompts/templates.py All LLM prompts, pure functions
│       ├── services/
│       │   ├── factory.py       DI composition root
│       │   ├── helper_sessions.py  Bounded, expiring helper threads
│       │   ├── llm/             base.py ABC + ollama.py
│       │   ├── stt/             base.py ABC + whisper.py + confidence.py
│       │   ├── tts/             base.py ABC + piper.py + voices.py
│       │   ├── storage/         base.py ABC + sqlite.py + exchanges.py (redo)
│       │   ├── scenario/        base.py ABC + static.py
│       │   └── audio/           conversion.py — ffmpeg subprocess
│       ├── conversation_levels/ Level catalogue + prompt-rule renderers (005), no tables
│       ├── practice_languages/  Language catalogue, names, voices, host name banks (006, 007), no tables
│       ├── conversation_turns/  Learner-turn, reply-relay, speech and turn-lock mechanics shared by
│       │                        chat, podcasts and guided practice (007, 012)
│       ├── conversation_summary/  Summary of any conversation, both languages, 1 table (007)
│       ├── podcasts/            Self-contained domain (007): catalog, prompts, routes, 4 tables,
│       │                        services/ (turn policy, casting, sanitiser, generator, surprise…)
│       ├── guided_practice/     Self-contained domain (012): routes, prompts, check_prompt, 3 tables,
│       │                        services/ (state, goals, hints, attempts, meaning check, storage…)
│       ├── flashcards/          Self-contained domain (Principle V)
│       │   ├── router.py        ← the domain's public interface
│       │   ├── models.py        7 tables
│       │   ├── schemas.py       Pydantic contracts
│       │   └── services/        classification, deck_generation, srs,
│       │                        session, analytics, llm_cache, storage
│       └── corrections/         Self-contained domain (Principle V)
│           ├── __init__.py      ← public interface + build_correction_strategy
│           ├── router.py        Replay endpoint for reload
│           ├── models.py        3 tables
│           ├── config.py        Named policy thresholds
│           ├── prompts.py       Evaluation, recast, repeat-request prompts
│           ├── schemas.py       Pydantic contracts + note serialisation
│           └── services/        evaluator, strategies, pause_tracker, storage
│
└── frontend/
    ├── vite.config.ts           Dev proxy, build → ../backend/static, Vitest thresholds
    ├── playwright.config.ts     E2E config, starts its own dev server
    ├── e2e/                     9 spec files + fixtures.ts
    └── src/
        ├── main.tsx             Providers, theme init
        ├── App.tsx              Routes
        ├── index.css            Design tokens
        ├── pages/               One per route
        ├── components/          chat/ · flashcards/ · guided/ · history/ · home/ · podcasts/ ·
        │                        scenario/ · settings/ · shared/
        ├── hooks/               useSSE, useRecorder, useAudio, useTheme, …; chat/ · flashcards/ ·
        │                        guided/ · home/ · podcasts/
        ├── services/            api.ts, flashcardsApi.ts, podcastsApi.ts, guidedApi.ts, and pure screen logic
        └── store/               conversationStore.tsx (context)
```

### Feature history

| Branch | Feature | Delivered |
|---|---|---|
| `001-speak-roleplay-chat` | Scenarios, voice/text chat, learning tools, word lookup + save, suggestions, expression helper, history, settings | Merged |
| `002-vocabulary-flashcards` | Word library, 4 deck algorithms, 4 practice modes, SRS, session summary, analytics dashboard | Merged |
| `003-mywords-page-redesign` | My Words page UI/UX | In progress on `develop` |
| `003-corrective-feedback-mode` | Off/Gentle/Strict grammar correction during practice, transcription-confidence gating, resume-aware chat screen | In progress |
| `004-llm-provider-selection` | Provider catalogue and registry, Claude through Claude Code (opt-in), conversation sessions, actionable provider errors | In progress |
| `005-conversation-difficulty-level` | Four conversation levels (Beginner–Natural) on Settings and in the chat header, applied to the partner's replies and the learner aids; experimental | In progress |
| `006-german-language-support` | German as a second practice language: catalogue, per-language voices, conversations that keep their language, flashcards per language | In progress |
| `007-podcast-mode` | Podcast episodes (One host, Panel, Listen) with code-chosen turns, cast hosts and per-host voices; ready-made, generated and Surprise me shows; a two-language Summary for every conversation | In progress |
| `008-language-onboarding-kit` | Language data as generated TOML files, the language kit (registry, pack, apply, backfill, verify, bench, report) behind the `language-kit` skill, language-independent benchmarks, Spanish's evaluation set, Italian as a third practice language | In progress |
| `010-recurring-podcast-shows` | Series of a show with the same hosts and a bounded memory, Recast and Start over, one-off episodes beside them, favourites and My shows, Find a new show, themed drop-downs everywhere; series experimental | In progress |
| `011-configurable-podcast-shows` | Podcast-style host talk with line kinds, address tags and a sign-off; sentence-by-sentence streaming; Episode settings and Today's subject with Suggest subjects; series settings with scopes; guests and missed-by marks; experimental | In progress |
| `012-guided-speaking` | Speech reviewed in the message box before it is sent, redo of the latest message in roleplay and guided practice, and guided practice: goals in the learner's language, hints in three steps, a meaning check, Something else | In progress |

`master` is the release branch; `develop` is the integration branch; feature branches are numbered and
created by `.specify/scripts/bash/create-new-feature.sh`.

---

## 11. Working on this codebase

### If you are a human contributor

1. Read the constitution first. It is short and it is binding.
2. Do not start with code. Start with `/speckit.specify` — the spec is the deliverable that everything
   else derives from.
3. Write the failing test first. This is checked, not assumed.
4. Run each shell command as its own step. The project rule against chaining with `&&`/`;`/`|` exists so a
   reviewer can approve commands individually; read-only pipelines are the exception.
5. Before any frontend change is "done": `npm run test:e2e` must pass, and the change must survive a manual
   accessibility check in both light and dark mode.
6. Python goes through `backend/.venv/` — always.

### If you are an LLM agent

The load-bearing context, in priority order:

1. **`CLAUDE.md`** — non-negotiable coding rules for this repo.
2. **`.specify/memory/constitution.md`** — the principles those rules encode.
3. **`specs/<feature>/spec.md` and `research.md`** — the intent and the rejected alternatives for whatever
   you are touching. Read these before proposing a design; the question may already be settled.
4. **`docs/design-system.md`** — mandatory before any UI work. Token violations are the single most common
   review failure.
5. **This document** — the shape of the whole system.

Traps specific to this codebase:

- Never instantiate a concrete provider inside a router or a service. Go through `factory.py`.
- Never import across domain boundaries — `app/flashcards/` reaches the rest of the app only through the
  shared ABCs and `factory.py`.
- Never hardcode a colour, a radius, or a shadow in the frontend.
- Never add a network call to a third-party service outside a provider interface. Local-only is the default,
  not a limit: a cloud provider is a catalogue entry and a registry builder, used only once the learner
  selects it (Principle VI).
- Any function over 20 lines needs a justification, and any SOLID violation needs a Complexity Tracking
  entry in the plan.

### Open items and known debt

Collected from the sections above so they are findable in one place:

| Item | Where | Severity |
|---|---|---|
| Token streaming is batched, not incremental — the typing effect is cosmetic | `app/routers/chat.py` | Accepted trade-off; revisit if perceived latency matters |
| `_add_column_if_missing()` cannot express renames, type changes, or backfills | `app/database.py` | Fine while changes stay additive; replace with Alembic otherwise |
| **Correction accuracy is not good enough on an 8B model** — see below | `app/corrections/` | Shipped with an in-app warning; a larger local model is blocked by 8 GB VRAM (T098). Claude is now selectable as the larger model (004), but not yet benchmarked. German (006) shows the same pattern: corrections fire but often suggest wrong fixes |
| **Conversation levels are not kept closely enough by an 8B model** — see below | `app/conversation_levels/` | Shipped with an in-app warning (005, T042); SC-001 missed, SC-003 partly missed |
| **German transcription misses SC-003 on every Whisper size** — 13/20 on `base`, 16/20 on `small`, 17/20 on `medium` (target 18/20), measured on Piper-synthesised speech | `app/services/stt/` | 006; misses are single umlaut words. `small` is the practical recommendation for German today; figures in `specs/006-german-language-support/benchmark-results.md` |
| Word-list search folds only ASCII case (`ILIKE`), so "über" does not find "Über" | `app/flashcards/services/sqlite_storage.py` | 006 research R12; Spanish has the same gap ("é"/"É"). Not a regression |
| **Podcast benchmarks not yet run** — SC-002 turn-taking, SC-003 single speaker, SC-004 speaker review, SC-005/SC-006 host language and level, SC-007/SC-008 generator, SC-009 latency, SC-012/SC-013 summary review | `backend/tests/integration/podcasts/`, `specs/007-podcast-mode/*-review-sheet.md` | 007 (T064, T074, T094, T102, T114, T123). The session that built 007 had no Ollama, Piper voices or Claude; every benchmark is written and deselected by default, and the review sheets are empty. Run them before calling 007 done |
| **Long podcast episodes outgrew Ollama's default context** (measured in 011, R18): a Long episode of Long lines reached 4,094 of 4,096 tokens | `app/services/llm/ollama_context.py` | Resolved for small models in 011: models up to 10 GB ask for 8,192 tokens on every request (3,882 used). On an 8 GB card that puts 22% of `llama3.1:8b` on the CPU instead of 14%, about 0.2–1.5 s more per line at p90. Both values are settings |
| **Configured host lines start slowly on `llama3.1:8b`** (011, SC-011): p90 to the first sentence's audio 5.7 s Short, 5.8 s Medium, 7.5 s Long at 8,192 tokens (target 5 s) | `app/podcasts/services/line_writer.py`, `spoken_parts.py` | Accepted by the learner; configured talk ships with an "Episode settings are experimental" note. Figures in `specs/011-configurable-podcast-shows/talk-review-sheet.md` |
| **Questions to the learner are often tagged for no one** (011, SC-012): 117 host questions in 40 episodes carried `[@all]` or no tag, so they did not hand the learner the turn | `app/podcasts/services/line_address.py`, `host_talk.py` | The tag share is 82%, but the tag chosen is often wrong on an 8B model. The experimental note tells the learner to press Jump in. A fallback that treats a final question as for the learner, when it names no host, is the next thing to try |
| **Beginner sentences run long** (011, SC-002): 7% of host sentences within 8 words (target 90%) | `app/conversation_levels/rules.py` (`with_sentence_rules`) | Accepted by the learner as it is |
| **A configured series opening is over the 60-token cue budget** (011): about 82 tokens, 105 with a guest | `app/podcasts/services/host_talk.py` (`series_open`) | 010's recollection plus 011's subject and guest; the one-off cues and the guest's greeting fit |
| **Two lint backlogs outside the gates** — `mypy app` reports 232 errors in 53 files and `prettier --check src` flags 132 files (both checked 2026-10-06) | `backend/app`, `frontend/src` | Found while planning 008; none in files 008 touches. `kit verify` therefore type-checks only `language_kit` and `app/language_data` (mypy follows the rest silently) and uses ESLint as the frontend lint gate. Clearing them is its own piece of work |
| **Italian misses both benchmarks on the default stack** (008): adherence 46/50 (target ≥ 95%; at least one of the 4 flags is false), transcription on Whisper `base` 6/20 (Paola) and 5/20 (Riccardo, x_low) against 18/20 | `specs/008-language-onboarding-kit/languages/it/` | Real `base` errors on Piper speech, plus number words that come back as digits. Italian ships like German did: usable in text and voice, with transcription weak on `base`. Re-run `kit.sh bench it` on Whisper `small` before recommending a size; judge the review sheet |
| German transcription re-measured through the kit (008): Whisper `base`, **17/20** with Thorsten and **12/20** with Kerstin (target 18/20); adherence **50/50** | `specs/008-language-onboarding-kit/languages/de/` | Same evaluation data and format as 006, now one table per voice. Confirms the 006 open item above |
| **Series recall is not reliable enough on an 8B model** (010): 19/20 second episodes refer back correctly (target ≥ 16), but 6/20 invent a memory (target 0) and 8/20 choose a new topic (target ≥ 18) | `app/podcasts/prompts.py`, `services/series_memory.py` | Shipped with an in-app "Series are experimental" note (T135). Two prompt fixes during the benchmark made topics reliable and learner points cleaner; inventions and broad topics remain. Figures and lines in `specs/010-recurring-podcast-shows/series-review-sheet.md`. Claude not yet benchmarked |
| **A long series opens about a second slower** (010, SC-006): median first line 2.14 s for episode 1, 3.13 s at episode 10 with full memory, each session warmed first as the episode screen does (target within 20%; 2026-10-18, `llama3.1:8b` partly on the CPU, 4.8 of 5.6 GB in VRAM). The first figures, unwarmed with the model fully on the GPU, were 1.06 s and 1.53 s | `app/podcasts/prompts.py`, `services/llm/ollama_session.py` | Two costs add up. The full series section (≤ 1,800 characters) is read when the first line is asked for: the Ollama warm-up is an empty preload that keeps the model loaded and never reads the prompt. And a `line` frame is sent once the whole line is written, so the measure includes episode 10's longer "welcome back, and bring up one thing from earlier" opening. Halving the text budget to 600 characters only reached +33% (2.10 s, 2.79 s), so the budget stays at 1,200 and series stay experimental. The catch-up wait before Start is p90 6.5 s (target ≤ 15 s) |
| **Guided practice and redo are not measured on `llama3.1:8b`** (012): SC-004, SC-007, SC-008 and SC-010 are open — see below | `app/guided_practice/` | By the learner's decision, live runs used Claude for now. Trials while planning suggest that SC-010 will be missed on this machine. Whether guided practice ships as experimental is the learner's decision |
| **SC-009 is open** (012): the median Beginner attempt should have at least four words | `app/guided_practice/` | It is about what learners say, so no benchmark can settle it; see below for a stand-in |
| `TurnLocks` and `OncePerKey` are in-process locks (012) | `app/conversation_turns/turn_locks.py`, `app/guided_practice/services/once_per_key.py` | Fine while the app is one Uvicorn process. With several, two replies could stream at once in one conversation, and one goal could be written twice; the conditional writes would still save only one goal |
| A request holds its database connection for the whole model call | `app/database.py` (`get_db`), every route that waits for a model | Not a leak: the connection goes back when the request ends. The pool has 15, far more than one learner uses, but a slow model with many open requests could use them up |

#### German on the default stack (006)

Measured by hand (`specs/006-german-language-support/benchmark-results.md`):

| Figure | Target | Measured |
|---|---|---|
| SC-002: German partner replies with no English or Spanish word (`llama3.1:8b`, 10 scenarios × 5 turns) | ≥ 95% | **50/50** |
| SC-003: German dictation transcribed with meaning and umlauts intact (Whisper `base`) | ≥ 18/20 | **13/20** |
| SC-003 on Whisper `small` / `medium` | ≥ 18/20 | **16/20** / **17/20** |

The partner's German is solid. Transcription is not: almost every miss is one umlaut word, and the
low-quality Kerstin voice used to generate the test audio is part of the gap (Thorsten scores one higher on
each model). Learners practising German by voice should choose `small` in Settings; the default stays
`base` because it is what runs acceptably on CPU. The benchmark has not been run on a real speaker.

#### Guided practice and redo (012)

**Nothing here is measured on the default stack.** The figures below come from the opt-in Claude provider
(Claude Code, `sonnet`) and say nothing about `llama3.1:8b`. Details and limits are in
`specs/012-guided-speaking/measurements.md`; the benchmarks are in
`backend/tests/integration/guided_practice/`, deselected by default.

| Figure | Target | `llama3.1:8b` on Ollama | Claude Code, `sonnet` | Date |
|---|---|---|---|---|
| SC-004: later replies / Summaries that mention a withdrawn fact (20 redos in roleplay) | 0 / 0 | **not measured** | 0 of 60 / 0 of 20 | 2026-12-24 and 25 |
| SC-007: goals that fit the partner's last line | ≥ 45 of 50 | **not measured** | 45 or 46, the rest doubtful (judged by Claude, not by a person) | 2026-12-24 |
| SC-007: goals that one word can meet / with practice-language words | 0 / 0 | **not measured** | 0 / 0 | 2026-12-24 |
| SC-008: good attempts accepted / bad ones caught (fixed set of 40, one run) | ≥ 18 / ≥ 15 of 20 | **not measured** | 20 / 20 | 2026-12-24 |
| SC-010: check result within 5 s | ≥ 90% | **not measured** | 12 of 16 (median 3.4 s, p90 6.1 s) | 2026-12-24 |
| SC-010: reply and next goal within a further 8 s | ≥ 90% | **not measured** | 9 of 16 (median 7.6 s, p90 12.3 s) | 2026-12-24 |
| SC-009: median words in a learner's Beginner attempt | ≥ 4 | open | open; the app's own Beginner hint phrases have a median of 8 (also after the FR-038 change of 25 Dec) | 2026-12-24 |

- **Speed is the weak point, even on Claude.** Writing the next goal takes most of the wait (median 5.5 s,
  against 1.1 s for the reply). The machine was running other tests at the time.
- **Goals after a goodbye are the odd ones**, such as "Ask for two bottles of water for your children." after
  "¡Hasta la próxima!".
- **The evaluation set is mostly clear cases**, and Claude also wrote its goals. Real learners may be harder to
  judge.

To measure the default stack, run the four benchmarks with `OPEN_LANGUAGE_BENCH_PROVIDER=ollama` and
`OPEN_LANGUAGE_BENCH_MODEL=llama3.1:8b`.

#### Roadmap: correction quality needs a larger model

Feature 003 ships Gentle and Strict as **experimental**, because the detection quality SC-003 asks for is
not reachable with the current default model.

Measured against `llama3.1:8b` on the fixed 20-sentence benchmark
(`tests/integration/corrections/test_correction_benchmark.py`, deselected from CI, run by hand):

| Figure | Target (SC-003) | Measured |
|---|---|---|
| Substantive errors detected | ≥ 8 / 10 | **10 / 10** |
| Correct sentences falsely flagged | 0 / 10 | **10 / 10** |

Detection is not the problem — restraint is. The model flags every correct sentence, and its inventions
are themselves wrong: `Ella es mi hermana` → `hermano`, or `examen` → `exámen`, which the prompt
explicitly rules out as a diacritic. A learner acting on that is being taught errors.

**What has already been tried**, so it is not repeated: explicit negative instructions per category; a
"most sentences are correct, never invent a mistake" framing; and a `verdict` field the model must commit
to before it may list anything. The verdict gate is kept — it can only suppress findings, never add them —
but it is structural restraint, not a fix. One probe measured it at 5/10 false positives and the result
did not reproduce, which is itself the finding: at this model size the outcome is dominated by prompt
wording noise rather than by the model's grasp of the grammar.

**The intended resolution was a larger model. It is blocked by VRAM** (benchmarked 2026-08-27, T098).
This host is an RTX 3070 Ti with **8 GB VRAM**, and the two larger candidates do not fit: `qwen3.6`
(23 GB) loads at 79% CPU / 21% GPU, and `llama3.1:70b` (42 GB) is worse. At that offload every turn
would exhaust the 8 s `correction_timeout_seconds` budget and fail open, so the feature would silently
do nothing. Their accuracy was not measured because it cannot matter on this hardware.

`mistral` (4.4 GB) does fit, and **inverts the failure** — three runs gave **7/10 detected, 0–1/10
false positives** at ~1.6 s/sentence, against `llama3.1:8b`'s 10/10 detected and 10/10 false positives.
Neither model satisfies SC-003, which needs ≥ 8 detected *and* 0 false positives: `mistral` meets the
restraint half and misses detection by one, `llama3.1:8b` meets detection and fails restraint entirely.

What `mistral` misses is specific — gender agreement (`el leche`), the *gustar* construction
(`Yo gusta mucho el café`), and the subjunctive (`Quiero que tú vienes`) — three common learner errors.
Its one intermittent false positive reorders a correct sentence (`A mí me gusta mucho el café` →
`Me gusta mucho el café a mí`), the unidiomatic-but-correct case FR-007 rules out.

**So the open decision is a trade, not a fix**: `mistral` is the better model for US3 ("Learner is not
nagged"), which is the story this feature actually fails, at the cost of three error classes going
undetected. `ollama_model` is left at `llama3.1:8b` pending that product call. Genuinely resolving
SC-003 needs either a GPU with more VRAM or a model in the 4–8 GB class that is stronger than both.

**Update (feature 004): a larger model is already an option.** A learner can select Claude on the Settings
screen and correction calls then run on it, at `medium` effort, through their own Claude plan — no new
hardware needed. It has not been measured against the SC-003 benchmark yet; running
`test_correction_benchmark.py` against Claude is the next step, and the local default stays
`llama3.1:8b` until the `mistral` trade above is decided.

Until then, the Settings screen carries a note stating that corrections come from the selected model, can
be wrong, should be treated as a reason to double-check rather than as the last word, and improve with a
larger model. That warning is load-bearing and should not be removed before the benchmark passes.

#### Roadmap: conversation levels need a closer-following model

Feature 005 ships the conversation level as **experimental**, because the default local model misses
SC-001. Measured against `llama3.1:8b` on 2026-09-26 with the fixed evaluation set (4 scenarios × 5
scripted learner turns per level; `tests/integration/conversation_levels/test_level_benchmark.py`,
deselected from CI, run by hand):

| Figure | Target | Measured |
|---|---|---|
| SC-001 Beginner replies within the length limits | ≥ 18 / 20 | **15 / 20** |
| SC-002 Elementary / Intermediate within the length limits | ≥ 17 / 20 each | **18 / 20 · 18 / 20** |
| SC-003 mean words per sentence, Beginner → Natural | strictly rising | 6.65 · **6.49** · 7.69 · 8.55 |
| SC-003 share of words outside the top 1,500 | strictly rising | 19.6% · 21.4% · 25.8% · 27.2% |
| SC-004 replies containing native-language words | 0 | **0** |

The model follows the direction of the levels (vocabulary rises at every step, and Natural is clearly the
most complex), but Beginner replies overshoot the one-or-two-sentence limit about one time in four, and
Beginner and Elementary sentences come out the same length. Tense compliance is marked by hand on the
review sheet the benchmark writes (`specs/005-conversation-difficulty-level/level-review-sheet.md`).

The thresholds were **not** lowered (spec Assumptions). The Settings screen carries a note that the local
model does not always keep to the level; like the corrections warning, it should stay until the benchmark
passes. Running the same benchmark with Claude selected is the obvious next measurement, and the
`LEVEL_CATALOG` numbers may be tuned (without changing the level order or the kind of limit) if a rerun
still shows Beginner and Elementary sentences at the same length.

**Resolved 2026-08-25:** the `upsert_srs_schedule()` signature mismatch that raised `TypeError` when a word
was promoted to Learned; unbounded `_helper_sessions` state; `_add_column_if_missing()` swallowing every
exception; a debug `print()` in the transcribe endpoint; a `from_cache` flag that always reported `true`;
two integration tests that silently depended on a real Ollama and Piper being installed; a
mixed-review deck test that failed roughly one run in five because its fixture issued the same word id to
two classifications; and a stray `backend/~/` scratch database left by a literal-tilde path.

**Resolved 2026-12-24 (012):** background speech that wrote through a closed request session, so that paths were
lost and each spoken reply used up a database connection (`1faf106`); and the integration suite, which ran the
app's start-up migrations on the learner's real database.
