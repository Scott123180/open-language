"""012 T116: the fixed set that measures the meaning check is complete and fair (SC-008)."""

import re
import tomllib
from collections import Counter
from pathlib import Path

import pytest

from app.conversation_levels import ConversationLevel
from app.guided_practice.services.goal_rules import kept_details, problem_with
from app.guided_practice.services.storage import GoalDetail
from app.services.scenario.static import StaticScenarioProvider

TESTS = Path(__file__).resolve().parents[2]
EVALUATION_FILE = TESTS / "integration" / "guided_practice" / "evaluation" / "attempts.toml"

EXPRESSES, PART_MISSING = "expresses_goal", "part_missing"
WRONG_ACT, NATIVE = "wrong_act", "native_language"
KINDS = {EXPRESSES, PART_MISSING, WRONG_ACT, NATIVE}
ACT = "act"
LANGUAGES = {"es", "de", "it"}

MIN_GOALS, MIN_SCENARIOS, MIN_LEVELS, MIN_QUESTIONS = 12, 5, 2, 2
ATTEMPTS_OF_EACH_VERDICT = 20
MIN_WRONG_ACTS, NATIVE_ATTEMPTS = 5, 2
MIN_OF_EACH_VERDICT_BY_LANGUAGE = 5

QUESTION = re.compile(r"^Ask (?:what|when|where|who|why|which|how|if|whether)\b")
YES, NO = re.compile(r"^Say yes\b"), re.compile(r"^Say no\b")


@pytest.fixture(scope="module")
def evaluation():
    return tomllib.loads(EVALUATION_FILE.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def goals(evaluation):
    return {goal["id"]: goal for goal in evaluation["goals"]}


@pytest.fixture(scope="module")
def attempts(evaluation):
    return evaluation["attempts"]


def _of_kind(attempts, kind):
    return [attempt for attempt in attempts if attempt["kind"] == kind]


def _count_goals(goals, pattern):
    return sum(bool(pattern.match(goal["text"])) for goal in goals.values())


def _normalised(text):
    return " ".join(re.findall(r"\w+", text.casefold()))


def test_records_which_model_wrote_the_goals_and_when(evaluation):
    source = evaluation["source"]

    assert source["provider"] and source["model"] and source["collected_on"]


# --- the goals -----------------------------------------------------------------------------


def test_goals_cover_languages_levels_and_scenarios(goals):
    known_scenarios = {scenario.id for scenario in StaticScenarioProvider().get_all()}
    scenarios = {goal["scenario"] for goal in goals.values()}

    assert len(goals) >= MIN_GOALS
    assert {goal["language"] for goal in goals.values()} == LANGUAGES
    assert len({ConversationLevel(goal["level"]) for goal in goals.values()}) >= MIN_LEVELS
    assert len(scenarios) >= MIN_SCENARIOS and scenarios <= known_scenarios


def test_goal_ids_and_texts_are_unique(evaluation):
    ids = [goal["id"] for goal in evaluation["goals"]]
    texts = [_normalised(goal["text"]) for goal in evaluation["goals"]]

    assert len(set(ids)) == len(ids)
    assert len(set(texts)) == len(texts)


def test_goals_hold_questions_a_yes_and_a_no(goals):
    assert _count_goals(goals, QUESTION) >= MIN_QUESTIONS
    assert _count_goals(goals, YES) >= 1
    assert _count_goals(goals, NO) >= 1


def test_every_goal_passes_the_goal_rules(goals):
    for goal in goals.values():
        details = tuple(GoalDetail(**detail) for detail in goal["details"])
        level = ConversationLevel(goal["level"])

        problem = problem_with(goal["text"], details, level, goal["partner_line"], ())

        assert problem is None, f"{goal['id']}: {problem}"


def test_every_goal_keeps_all_its_details(goals):
    for goal in goals.values():
        raw = [f"{detail['kind']}: {detail['text']}" for detail in goal["details"]]

        kept = [{"kind": d.kind, "text": d.text} for d in kept_details(goal["text"], raw)]

        assert kept == goal["details"], goal["id"]


def test_every_goal_is_attempted(goals, attempts):
    assert {attempt["goal"] for attempt in attempts} == set(goals)


# --- the attempts --------------------------------------------------------------------------


def test_half_of_the_attempts_express_their_goal(attempts):
    kinds = Counter(attempt["kind"] for attempt in attempts)

    assert set(kinds) == KINDS
    assert kinds[EXPRESSES] == ATTEMPTS_OF_EACH_VERDICT
    assert len(attempts) - kinds[EXPRESSES] == ATTEMPTS_OF_EACH_VERDICT
    assert kinds[WRONG_ACT] >= MIN_WRONG_ACTS
    assert kinds[NATIVE] == NATIVE_ATTEMPTS


def test_both_verdicts_are_spread_over_the_languages(goals, attempts):
    spread = Counter(
        (goals[attempt["goal"]]["language"], attempt["kind"] == EXPRESSES) for attempt in attempts
    )

    for language in LANGUAGES:
        assert spread[language, True] >= MIN_OF_EACH_VERDICT_BY_LANGUAGE, language
        assert spread[language, False] >= MIN_OF_EACH_VERDICT_BY_LANGUAGE, language


def test_attempts_are_unique(attempts):
    texts = [_normalised(attempt["text"]) for attempt in attempts]

    assert all(texts)
    assert len(set(texts)) == len(texts)


def test_missing_details_exist_in_the_goal(goals, attempts):
    for attempt in _of_kind(attempts, PART_MISSING):
        places = range(1, len(goals[attempt["goal"]]["details"]) + 1)

        assert attempt["missing"], attempt["text"]
        assert set(attempt["missing"]) <= set(places), attempt["text"]
        assert len(set(attempt["missing"])) == len(attempt["missing"]), attempt["text"]


def test_only_a_goal_with_an_act_is_missed_by_its_act(goals, attempts):
    for attempt in _of_kind(attempts, WRONG_ACT):
        goal = goals[attempt["goal"]]["text"]

        assert attempt["missing"] == [ACT], attempt["text"]
        assert any(act.match(goal) for act in (QUESTION, YES, NO)), goal


def test_wrong_acts_hold_a_question_a_yes_and_a_no(goals, attempts):
    missed = [goals[attempt["goal"]]["text"] for attempt in _of_kind(attempts, WRONG_ACT)]

    for act in (QUESTION, YES, NO):
        assert any(act.match(goal) for goal in missed), act.pattern


def test_nothing_is_marked_missing_in_the_other_attempts(attempts):
    for attempt in (*_of_kind(attempts, EXPRESSES), *_of_kind(attempts, NATIVE)):
        assert attempt["missing"] == [], attempt["text"]
