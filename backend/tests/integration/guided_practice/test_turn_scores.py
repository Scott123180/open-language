"""012 T149: how the turn benchmark judges its times (SC-010), on rows of our own."""

import pytest

from tests.integration.guided_practice.turn_scores import TurnRow, turn_totals


def _row(check=2.0, reply=3.0, goal=3.0, verdict="accepted") -> TurnRow:
    return TurnRow(0, "es", verdict, check, reply, goal, 0)


def test_the_time_after_a_check_is_the_reply_and_the_next_goal_together():
    assert _row(reply=4.5, goal=3.6).next_seconds == 8.1


def test_each_limit_is_counted_on_its_own():
    rows = [_row()] * 8 + [_row(check=5.1), _row(goal=5.1)]

    totals = turn_totals(rows)

    assert (totals.turns, totals.checks_in_time, totals.next_in_time) == (10, 9, 9)
    assert totals.is_met


@pytest.mark.parametrize("slow", [{"check": 5.1}, {"reply": 9.0}])
def test_fewer_than_nine_in_ten_in_time_misses_the_target(slow):
    assert not turn_totals([_row()] * 8 + [_row(**slow)] * 2).is_met


def test_a_time_of_exactly_the_limit_is_in_time():
    assert turn_totals([_row(check=5.0, reply=5.0, goal=3.0)]).is_met


def test_a_failed_check_is_never_in_time():
    totals = turn_totals([_row(check=1.0, verdict="failed")])

    assert (totals.checks_in_time, totals.failed_checks) == (0, 1)
