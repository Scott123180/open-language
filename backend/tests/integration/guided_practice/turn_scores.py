"""Judging the times of a guided turn against SC-010."""

import statistics
from dataclasses import dataclass

from app.guided_practice.models import AttemptState
from tests.integration.guided_practice.benchmark_results import percentile_90

CHECK_LIMIT_SECONDS, NEXT_LIMIT_SECONDS = 5.0, 8.0
SHARE_IN_TIME = 0.9
ACCEPTED = "accepted"


@dataclass(frozen=True)
class TurnRow:
    group: int
    language: str
    verdict: str
    """ "accepted", or the state of an attempt that then joined through Continue."""
    check_seconds: float
    reply_seconds: float
    goal_seconds: float
    goal_rewrites: int

    @property
    def next_seconds(self) -> float:
        return round(self.reply_seconds + self.goal_seconds, 1)

    @property
    def is_check_in_time(self) -> bool:
        is_answered = self.verdict != AttemptState.FAILED.value
        return is_answered and self.check_seconds <= CHECK_LIMIT_SECONDS


@dataclass(frozen=True)
class TurnTotals:
    turns: int
    checks_in_time: int
    failed_checks: int
    next_in_time: int
    median_check: float
    p90_check: float
    median_reply: float
    median_goal: float
    median_next: float
    p90_next: float

    @property
    def is_met(self) -> bool:
        needed = SHARE_IN_TIME * self.turns
        return self.checks_in_time >= needed and self.next_in_time >= needed


def turn_totals(rows: list[TurnRow]) -> TurnTotals:
    checks = [row.check_seconds for row in rows]
    following = [row.next_seconds for row in rows]
    return TurnTotals(
        turns=len(rows),
        checks_in_time=sum(row.is_check_in_time for row in rows),
        failed_checks=sum(row.verdict == AttemptState.FAILED.value for row in rows),
        next_in_time=sum(seconds <= NEXT_LIMIT_SECONDS for seconds in following),
        median_check=statistics.median(checks),
        p90_check=percentile_90(checks),
        median_reply=statistics.median(row.reply_seconds for row in rows),
        median_goal=statistics.median(row.goal_seconds for row in rows),
        median_next=statistics.median(following),
        p90_next=percentile_90(following),
    )
