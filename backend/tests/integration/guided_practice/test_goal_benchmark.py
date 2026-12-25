"""SC-007, and the stand-in for SC-009: fifty goals, five to a conversation (012 T148).

Run by hand from `backend/`, one conversation at a time or all together:

    .venv/bin/pytest -m benchmark -s --no-cov \
        tests/integration/guided_practice/test_goal_benchmark.py -k group-01

It asks Claude's `sonnet` unless OPEN_LANGUAGE_BENCH_PROVIDER and OPEN_LANGUAGE_BENCH_MODEL say
otherwise. The figures and a review sheet go to OPEN_LANGUAGE_BENCH_OUT, or a folder for temporary
files. Whether a goal fits the partner's line is for the person who reads the sheet; only what
code can count is asserted. The meaning check is a stand-in here, since it has its own benchmark.
"""

from dataclasses import dataclass
from pathlib import Path

import pytest

from app.guided_practice import prompts
from app.guided_practice.services import goal_rules, goal_writer, goals, hint_rules, hint_writer
from app.main import app
from app.practice_languages import PRACTICE_LANGUAGES
from app.services.factory import get_meaning_check
from tests.integration.guided_practice.benchmark_results import (
    OUTPUT_FOLDER,
    ResultsFile,
    version_of,
)
from tests.integration.guided_practice.goal_scores import (
    GoalRow,
    copied_examples,
    goal_totals,
    review_sheet,
)
from tests.integration.guided_practice.guided_player import (
    GoalPlayer,
    RejectionLog,
    read_scene_endings,
)
from tests.integration.guided_practice.real_guided_app import RealGuidedApp, real_guided_app
from tests.support.accept_every_attempt import AcceptEveryAttempt

pytestmark = pytest.mark.benchmark

GOALS_PER_CHAT = 5
MINIMUM_WORDS_AT_BEGINNER = 4
RESULTS_PATH = OUTPUT_FOLDER / "open-language-goals.json"
SHEET_PATH = OUTPUT_FOLDER / "open-language-goals-review.md"
VERSIONED = (prompts, goals, goal_writer, goal_rules, hint_writer, hint_rules)


@dataclass(frozen=True)
class LiveScene:
    language: str
    level: str
    scenario: str


ENDINGS = read_scene_endings(Path(__file__).parent / "evaluation" / "scene_endings.toml")
CHATS = (
    LiveScene("es", "beginner", "buy-train-ticket"),
    LiveScene("de", "beginner", "check-into-hotel"),
    LiveScene("it", "beginner", "ask-for-directions"),
    LiveScene("es", "elementary", "order-at-restaurant"),
    LiveScene("de", "elementary", "call-doctors-office"),
    LiveScene("it", "natural", "visit-pharmacy"),
    LiveScene("es", "intermediate", "job-interview"),
    LiveScene("de", "natural", "rent-a-car"),
    *ENDINGS,
)


def _play(real: RealGuidedApp, rejections: RejectionLog, group: int) -> list[GoalRow]:
    scene = CHATS[group]
    chat = real.start(scene.scenario, scene.language, scene.level)
    player = GoalPlayer(chat, rejections, group, scene.language, scene.level, scene.scenario)
    if scene in ENDINGS:
        return player.play_ending(real.storage, scene, GOALS_PER_CHAT)
    return player.play(GOALS_PER_CHAT)


def _show(row: GoalRow) -> None:
    print(  # noqa: T201
        f"\n{row.goal_seconds:5.1f} s  {row.partner_line}\n        {row.goal}  {row.details}\n"
        f"{row.hint_seconds:5.1f} s  {row.phrase}  {row.hint_words}"
    )
    for problem in (*row.rejected, *row.hints_rejected):
        print(f"        REFUSED {problem}")  # noqa: T201
    flagged = row.practice_words, row.english_words, copied_examples(row.goal)
    if any(flagged):
        print(f"        practice language, English, copied: {flagged}")  # noqa: T201


@pytest.mark.parametrize("group", range(len(CHATS)), ids=lambda group: f"group-{group + 1:02}")
def test_goals_fit_the_conversation_and_their_rules(tmp_path, monkeypatch, group):
    rejections = RejectionLog.watching(monkeypatch)
    with real_guided_app(tmp_path) as real:
        app.dependency_overrides[get_meaning_check] = AcceptEveryAttempt
        rows = _play(real, rejections, group)
    for row in rows:
        _show(row)

    version = version_of(VERSIONED)
    all_so_far = ResultsFile(RESULTS_PATH, version, GoalRow).add(group, rows)
    SHEET_PATH.write_text(review_sheet(all_so_far), "utf-8")
    totals = goal_totals(all_so_far)

    print(f"\ncalls: {real.count()}\n{version}: {totals}\n{SHEET_PATH}")  # noqa: T201
    print(f"not covered: {set(PRACTICE_LANGUAGES) - {c.language for c in CHATS}}")  # noqa: T201
    assert len(rows) == GOALS_PER_CHAT
    if len(all_so_far) == len(CHATS) * GOALS_PER_CHAT:
        assert totals.refusals == 0
        assert totals.median_beginner_words >= MINIMUM_WORDS_AT_BEGINNER
