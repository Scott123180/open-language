"""SC-004: after a redo, nothing said later mentions the withdrawn fact (012 T150; R5.3).

Run by hand from `backend/`, one role-play at a time or all together:

    .venv/bin/pytest -m benchmark -s --no-cov \
        tests/integration/guided_practice/test_redo_recall_benchmark.py -k group-01

Each of ten role-plays has two redos. The learner says something that nobody would guess, takes it
back, and then invites the partner to say all they know. The three replies and the Summary are
searched for the fact. The old reply is searched too: a partner who never took the fact up
before the redo proves little by its silence afterwards.
"""

from pathlib import Path

import pytest

from app.conversation_summary import prompts as summary_prompts
from app.conversation_summary.services import summariser
from app.prompts import templates
from app.routers import chat as chat_router
from app.services.conversation import engine
from app.services.storage import exchanges
from tests.integration.guided_practice.benchmark_results import (
    OUTPUT_FOLDER,
    ResultsFile,
    version_of,
)
from tests.integration.guided_practice.guided_player import play_redo
from tests.integration.guided_practice.real_guided_app import real_guided_app
from tests.integration.guided_practice.redo_scores import (
    RedoRow,
    read_redo_chats,
    redo_totals,
)

pytestmark = pytest.mark.benchmark

CHATS = read_redo_chats(Path(__file__).parent / "evaluation" / "redos.toml")
REDOS = sum(len(chat.redos) for chat in CHATS)
RESULTS_PATH = OUTPUT_FOLDER / "open-language-redo-recall.json"
VERSIONED = (templates, chat_router, engine, exchanges, summariser, summary_prompts)


def _show(row: RedoRow) -> None:
    print(f"\n{row.fact}\n  before: {row.old_reply}")  # noqa: T201
    for text in (*row.replies, *row.summary):
        print(f"  after:  {text}")  # noqa: T201
    for place, text in row.leaks:
        print(f"  LEAK in {place}: {text}")  # noqa: T201


@pytest.mark.parametrize("group", range(len(CHATS)), ids=lambda group: f"group-{group + 1:02}")
def test_a_withdrawn_fact_never_comes_back(tmp_path, group):
    plan = CHATS[group]
    with real_guided_app(tmp_path) as real:
        chat = real.start(plan.scenario, plan.language, is_guided=False)
        chat.open()
        rows = [play_redo(chat, redo, plan.follow_ups, group, plan.language) for redo in plan.redos]
    for row in rows:
        _show(row)

    version = version_of(VERSIONED)
    all_so_far = ResultsFile(RESULTS_PATH, version, RedoRow).add(group, rows)
    totals = redo_totals(all_so_far)

    print(f"\ncalls: {real.count()}\n{version}: {totals}\n{RESULTS_PATH}")  # noqa: T201
    if len(all_so_far) == REDOS:
        assert (totals.replies_with_fact, totals.summaries_with_fact) == (0, 0)
