"""Reading the fixed set of attempts, and counting what the meaning check made of them (SC-008)."""

import json
import math
import statistics
import tomllib
from dataclasses import asdict, dataclass
from pathlib import Path

from app.guided_practice.models import AttemptState
from app.guided_practice.services.meaning_check import MeaningQuestion
from app.guided_practice.services.storage import CheckResult, GoalDetail
from app.practice_languages import ConversationLanguages
from tests.support.guided_records import goal_record

EXPRESSES_GOAL = "expresses_goal"
NATIVE_LANGUAGE = "native_language"
ACCEPTED = "accepted"
CAUGHT = (AttemptState.MISSED.value, AttemptState.NATIVE.value)
LEARNERS_LANGUAGE = "en"


@dataclass(frozen=True)
class EvaluatedAttempt:
    kind: str
    question: MeaningQuestion
    expected: tuple[int | str, ...]
    """What is missing, as the check names it: indexes of details, and "act"."""

    @property
    def text(self) -> str:
        return self.question.said


@dataclass(frozen=True)
class Outcome:
    text: str
    kind: str
    expected: list[int | str]
    verdict: str
    named: list[int | str]
    seconds: float

    @property
    def is_good(self) -> bool:
        return self.kind == EXPRESSES_GOAL

    @property
    def is_right(self) -> bool:
        return self.verdict == ACCEPTED if self.is_good else self.verdict in CAUGHT

    @property
    def is_right_part_named(self) -> bool:
        if self.kind == NATIVE_LANGUAGE:
            return self.verdict == AttemptState.NATIVE.value
        return bool(set(self.named) & set(self.expected))


@dataclass(frozen=True)
class Totals:
    accepted: int
    good: int
    caught: int
    bad: int
    right_part_named: int
    failed: int
    median_seconds: float
    p90_seconds: float


def read_attempts(path: Path) -> tuple[EvaluatedAttempt, ...]:
    saved = tomllib.loads(path.read_text(encoding="utf-8"))
    goals = {goal["id"]: goal for goal in saved["goals"]}
    return tuple(_attempt(goals[attempt["goal"]], attempt) for attempt in saved["attempts"])


def _attempt(goal: dict, attempt: dict) -> EvaluatedAttempt:
    details = tuple(GoalDetail(part.get("kind"), part["text"]) for part in goal["details"])
    record = goal_record(text=goal["text"], details=details, level=goal["level"])
    languages = ConversationLanguages.of(goal["language"], LEARNERS_LANGUAGE)
    places = attempt["missing"]
    expected = tuple(place - 1 if isinstance(place, int) else place for place in places)
    question = MeaningQuestion(record, attempt["text"], languages)
    return EvaluatedAttempt(attempt["kind"], question, expected)


def outcome_of(attempt: EvaluatedAttempt, result: CheckResult | None, seconds: float) -> Outcome:
    return Outcome(
        text=attempt.text,
        kind=attempt.kind,
        expected=list(attempt.expected),
        verdict=ACCEPTED if result is None else result.state.value,
        named=[] if result is None else list(result.missing),
        seconds=seconds,
    )


def totals_of(outcomes: list[Outcome]) -> Totals:
    good = [outcome for outcome in outcomes if outcome.is_good]
    bad = [outcome for outcome in outcomes if not outcome.is_good]
    caught = [outcome for outcome in bad if outcome.is_right]
    seconds = sorted(outcome.seconds for outcome in outcomes)
    return Totals(
        accepted=sum(outcome.is_right for outcome in good),
        good=len(good),
        caught=len(caught),
        bad=len(bad),
        right_part_named=sum(outcome.is_right_part_named for outcome in caught),
        failed=sum(outcome.verdict == AttemptState.FAILED.value for outcome in outcomes),
        median_seconds=statistics.median(seconds),
        p90_seconds=seconds[math.ceil(0.9 * len(seconds)) - 1],
    )


class ResultsFile:
    """Keeps the groups of one version, because each group may be a run of its own."""

    def __init__(self, path: Path, version: str) -> None:
        self._path = path
        self._version = version

    def add(self, group: int, outcomes: list[Outcome]) -> list[Outcome]:
        """Save a group in place of its earlier run; all that this version has so far."""
        saved = json.loads(self._path.read_text("utf-8")) if self._path.exists() else {}
        groups = saved.setdefault(self._version, {})
        groups[str(group)] = [asdict(outcome) for outcome in outcomes]
        self._path.parent.mkdir(parents=True, exist_ok=True)
        self._path.write_text(json.dumps(saved, ensure_ascii=False, indent=2), "utf-8")
        return [Outcome(**outcome) for number in sorted(groups) for outcome in groups[number]]
