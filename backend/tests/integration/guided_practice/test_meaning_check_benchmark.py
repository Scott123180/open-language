"""SC-008 and the check's part of SC-010, on the fixed set of 40 attempts (012 T126).

Run by hand, one group of ten at a time or all four together:

    .venv/bin/pytest -m benchmark -s --no-cov \
        tests/integration/guided_practice/test_meaning_check_benchmark.py -k group-1

It asks Claude's `sonnet` unless OPEN_LANGUAGE_BENCH_PROVIDER and OPEN_LANGUAGE_BENCH_MODEL say
otherwise. Results go to OPEN_LANGUAGE_BENCH_OUT, or a folder for temporary files, never into the
repository. Groups add up as long as neither the model nor the check has changed, and the targets
are asserted once all four are in.
"""

import hashlib
import os
import tempfile
import time
from datetime import UTC, datetime
from pathlib import Path

import pytest

from app.guided_practice import check_prompt
from app.guided_practice.models import AttemptState
from app.guided_practice.services import goal_act, meaning_check
from app.guided_practice.services.meaning_check import MeaningCheck
from app.guided_practice.services.storage import CheckResult
from app.services import factory
from app.services.llm.base import LLMError
from app.services.storage.base import AppSettingsRecord
from tests.integration.guided_practice.meaning_check_scores import (
    EvaluatedAttempt,
    Outcome,
    ResultsFile,
    outcome_of,
    read_attempts,
    totals_of,
)

pytestmark = pytest.mark.benchmark

ATTEMPTS_FILE = Path(__file__).parent / "evaluation" / "attempts.toml"
GROUPS, GROUP_SIZE = 4, 10
MINIMUM_ACCEPTED, MINIMUM_CAUGHT = 18, 15
PROVIDER = os.environ.get("OPEN_LANGUAGE_BENCH_PROVIDER", "claude")
MODEL = os.environ.get("OPEN_LANGUAGE_BENCH_MODEL", "sonnet")
OUTPUT_FOLDER = os.environ.get("OPEN_LANGUAGE_BENCH_OUT") or tempfile.gettempdir()
RESULTS_PATH = Path(OUTPUT_FOLDER) / "open-language-meaning-check.json"


def _version() -> str:
    """The model and a digest of all that decides a verdict, so that no two versions mix."""
    sources = (Path(module.__file__) for module in (check_prompt, goal_act, meaning_check))
    digest = hashlib.sha256(b"".join(source.read_bytes() for source in sources)).hexdigest()
    return f"{PROVIDER} {MODEL} {digest[:12]}"


@pytest.fixture
def check() -> MeaningCheck:
    """As the app builds it, for a learner who chose this provider and model."""
    chosen = AppSettingsRecord(
        llm_provider=PROVIDER,
        llm_model=MODEL,
        target_language="es",
        native_language="en",
        suggestion_count=1,
        whisper_model="base",
        updated_at=datetime.now(UTC),
    )
    return factory.get_meaning_check(factory.get_meaning_check_llm(chosen))


def _judge(check: MeaningCheck, attempt: EvaluatedAttempt) -> Outcome:
    started = time.perf_counter()
    try:
        result = check.check(attempt.question)
    except LLMError as exc:
        print(f"  {exc}")  # noqa: T201
        result = CheckResult(AttemptState.FAILED)
    return outcome_of(attempt, result, round(time.perf_counter() - started, 1))


def _show(attempt: EvaluatedAttempt, outcome: Outcome) -> None:
    mark = "ok   " if outcome.is_right else "WRONG"
    print(  # noqa: T201
        f"{mark} {outcome.seconds:5.1f} s  {outcome.kind}: {outcome.verdict} {outcome.named}, "
        f"expected {outcome.expected}\n        {attempt.question.goal.text}\n        {outcome.text}"
    )


@pytest.mark.parametrize("group", range(GROUPS), ids=lambda group: f"group-{group + 1}")
def test_the_check_accepts_what_was_said_and_catches_what_was_not(check, group):
    attempts = read_attempts(ATTEMPTS_FILE)[group * GROUP_SIZE : (group + 1) * GROUP_SIZE]
    outcomes = [_judge(check, attempt) for attempt in attempts]
    for attempt, outcome in zip(attempts, outcomes, strict=True):
        _show(attempt, outcome)

    all_so_far = ResultsFile(RESULTS_PATH, _version()).add(group, outcomes)
    totals = totals_of(all_so_far)

    print(f"{_version()}, {len(all_so_far)} attempts: {totals}\n{RESULTS_PATH}")  # noqa: T201
    assert len(outcomes) == GROUP_SIZE
    if len(all_so_far) == GROUPS * GROUP_SIZE:
        assert totals.accepted >= MINIMUM_ACCEPTED
        assert totals.caught >= MINIMUM_CAUGHT
