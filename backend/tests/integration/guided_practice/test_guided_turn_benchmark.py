"""SC-010: seconds for the check, and for the reply and the next goal after it (012 T149).

Run by hand from `backend/`, one conversation at a time or all together:

    .venv/bin/pytest -m benchmark -s --no-cov \
        tests/integration/guided_practice/test_guided_turn_benchmark.py -k group-1

The target is for the default local model, so run it with OPEN_LANGUAGE_BENCH_PROVIDER=ollama and
OPEN_LANGUAGE_BENCH_MODEL for that. It times what a client waits for: the whole answer of each
request. The reply shows sooner on the page, because its words stream.
"""

import pytest

from app.guided_practice import check_prompt, prompts
from app.guided_practice.services import attempts, goal_writer, goals, meaning_check
from app.prompts import templates
from app.routers import chat as chat_router
from tests.integration.guided_practice.benchmark_results import (
    OUTPUT_FOLDER,
    ResultsFile,
    version_of,
)
from tests.integration.guided_practice.guided_player import RejectionLog, play_turn
from tests.integration.guided_practice.real_guided_app import real_guided_app
from tests.integration.guided_practice.turn_scores import TurnRow, turn_totals

pytestmark = pytest.mark.benchmark

TURNS_PER_CHAT = 4
RESULTS_PATH = OUTPUT_FOLDER / "open-language-guided-turns.json"
VERSIONED = (
    prompts, check_prompt, attempts, goals, goal_writer, meaning_check, templates, chat_router,
)  # fmt: skip
CHATS = (
    ("es", "beginner", "buy-train-ticket"),
    ("de", "elementary", "check-into-hotel"),
    ("it", "intermediate", "order-at-restaurant"),
    ("es", "natural", "ask-for-directions"),
)


@pytest.mark.parametrize("group", range(len(CHATS)), ids=lambda group: f"group-{group + 1}")
def test_the_check_and_the_next_goal_come_in_time(tmp_path, monkeypatch, group):
    rejections = RejectionLog.watching(monkeypatch)
    language, level, scenario = CHATS[group]
    with real_guided_app(tmp_path) as real:
        chat = real.start(scenario, language, level)
        chat.open()
        chat.goal()
        rows = [play_turn(chat, rejections, group, language) for _turn in range(TURNS_PER_CHAT)]
    for row in rows:
        print(f"\n{row}, next: {row.next_seconds}")  # noqa: T201

    version = version_of(VERSIONED)
    all_so_far = ResultsFile(RESULTS_PATH, version, TurnRow).add(group, rows)
    totals = turn_totals(all_so_far)

    print(f"calls: {real.count()}\n{version}: {totals}\n{RESULTS_PATH}")  # noqa: T201
    if len(all_so_far) == len(CHATS) * TURNS_PER_CHAT:
        assert totals.is_met
