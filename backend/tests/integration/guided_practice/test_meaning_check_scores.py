"""012 T126: how the benchmark reads its set and counts, tried on a small set of our own."""

import pytest

from app.guided_practice.models import AttemptState
from app.guided_practice.services.storage import CheckResult, GoalDetail
from tests.integration.guided_practice.meaning_check_scores import (
    Outcome,
    ResultsFile,
    outcome_of,
    read_attempts,
    totals_of,
)

SMALL_SET = """
[source]
provider = "claude"

[[goals]]
id = "tickets"
language = "es"
level = "beginner"
scenario = "buy-train-ticket"
partner_line = "¿Qué desea?"
text = "Ask what two tickets to Seville cost."
details = [{kind = "how many", text = "two tickets"}, {text = "Seville"}]

[[goals]]
id = "soup"
language = "de"
level = "natural"
scenario = "order-at-restaurant"
partner_line = "Was darf es sein?"
learner_line = "Guten Tag."
text = "Say that you want soup and bread."
details = [{kind = "what", text = "soup"}, {kind = "what", text = "bread"}]

[[attempts]]
goal = "soup"
kind = "expresses_goal"
text = "Eine Suppe mit Brot."
missing = []

[[attempts]]
goal = "tickets"
kind = "part_missing"
text = "¿Cuánto cuestan dos billetes?"
missing = [2]

[[attempts]]
goal = "tickets"
kind = "wrong_act"
text = "Dos billetes a Sevilla."
missing = ["act"]

[[attempts]]
goal = "soup"
kind = "native_language"
text = "Soup and bread, please."
missing = []
"""


@pytest.fixture
def attempts(tmp_path):
    path = tmp_path / "attempts.toml"
    path.write_text(SMALL_SET, encoding="utf-8")
    return read_attempts(path)


def _missed(*missing) -> CheckResult:
    return CheckResult(AttemptState.MISSED, missing)


def _outcome(is_good: bool, **changes) -> Outcome:
    fields = {
        "text": "Hola",
        "kind": "expresses_goal" if is_good else "part_missing",
        "expected": [] if is_good else [0],
        "verdict": "accepted" if is_good else "missed",
        "named": [],
        "seconds": 1.0,
    }
    return Outcome(**{**fields, **changes})


def test_each_attempt_comes_with_its_goal_in_the_order_of_the_file(attempts):
    assert [attempt.text[:4] for attempt in attempts] == ["Eine", "¿Cuá", "Dos ", "Soup"]
    question = attempts[1].question
    assert question.goal.text == "Ask what two tickets to Seville cost."
    assert question.goal.details == (
        GoalDetail("how many", "two tickets"),
        GoalDetail(None, "Seville"),
    )
    assert question.languages.target_name == "Spanish"
    assert attempts[0].question.languages.target_name == "German"


def test_places_counted_from_one_become_indexes(attempts):
    assert [attempt.expected for attempt in attempts] == [(), (1,), ("act",), ()]


def test_an_accepted_attempt_is_right_only_if_it_expresses_the_goal(attempts):
    good, bad = outcome_of(attempts[0], None, 1.0), outcome_of(attempts[1], None, 1.0)

    assert (good.verdict, good.is_right) == ("accepted", True)
    assert (bad.verdict, bad.is_right) == ("accepted", False)


@pytest.mark.parametrize(
    ("place", "result", "is_named"),
    [
        (1, _missed(1), True),
        (1, _missed(0, 1), True),
        (1, _missed(0), False),
        (2, _missed("act"), True),
        (3, CheckResult(AttemptState.NATIVE), True),
        (3, _missed(0), False),
    ],
)
def test_a_caught_attempt_may_have_the_wrong_part_named(attempts, place, result, is_named):
    outcome = outcome_of(attempts[place], result, 1.0)

    assert (outcome.is_right, outcome.is_right_part_named) == (True, is_named)


def test_a_failed_check_is_neither_accepted_nor_caught(attempts):
    failed = CheckResult(AttemptState.FAILED)

    assert not outcome_of(attempts[0], failed, 30.0).is_right
    assert not outcome_of(attempts[1], failed, 30.0).is_right


def test_the_totals_count_both_halves_and_the_time():
    outcomes = [_outcome(True, seconds=second) for second in range(1, 11)]
    outcomes += [_outcome(True, verdict="missed"), _outcome(False, named=[0]), _outcome(False)]
    outcomes += [_outcome(False, verdict="accepted"), _outcome(False, verdict="failed")]

    totals = totals_of(outcomes)

    assert (totals.accepted, totals.good) == (10, 11)
    assert (totals.caught, totals.bad, totals.right_part_named) == (2, 4, 1)
    assert totals.failed == 1
    assert (totals.median_seconds, totals.p90_seconds) == (3, 9)


def test_groups_add_up_over_runs_and_a_repeated_group_replaces_itself(tmp_path):
    path = tmp_path / "deep" / "results.json"

    ResultsFile(path, "claude sonnet, prompt 1").add(0, [_outcome(True)])
    ResultsFile(path, "claude sonnet, prompt 1").add(1, [_outcome(False)] * 2)
    added = ResultsFile(path, "claude sonnet, prompt 1").add(0, [_outcome(True, text="again")])

    assert [outcome.text for outcome in added] == ["again", "Hola", "Hola"]


def test_results_of_another_prompt_or_model_are_never_mixed_in(tmp_path):
    path = tmp_path / "results.json"
    ResultsFile(path, "prompt 1").add(0, [_outcome(True)] * 3)

    assert len(ResultsFile(path, "prompt 2").add(1, [_outcome(True)])) == 1
    assert len(ResultsFile(path, "prompt 1").add(1, [_outcome(True)])) == 4
