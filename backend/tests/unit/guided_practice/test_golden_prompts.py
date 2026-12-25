"""012 FR-038: Beginner has rules of its own, and every other level's prompts stay as they were.

The golden files hold the prompts from before Beginner got its rules.
"""

from pathlib import Path

import pytest

from app.conversation_levels import ConversationLevel
from app.guided_practice.prompts import (
    GoalRequest,
    HintRequest,
    goal_prompt,
    hint_prompt,
    hint_rewrite_prompt,
    rewrite_prompt,
)
from app.guided_practice.services.goal_rules import GoalFault, GoalProblem
from app.guided_practice.services.hint_rules import HintProblem
from app.practice_languages import ConversationLanguages

GOLDEN = Path(__file__).parent / "golden"
LANGUAGES = ConversationLanguages.of("es", "en")
PARTNER_LINE = "Buenos días. ¿Qué desea?"
OTHER_LEVELS = [level for level in ConversationLevel if level != ConversationLevel.BEGINNER]
GOAL_PROBLEMS = (
    GoalProblem.UNREADABLE,
    GoalProblem.NO_VERB,
    GoalProblem.TOO_LONG,
    GoalProblem.TOO_FEW_DETAILS,
    GoalProblem.PRACTICE_LANGUAGE,
    GoalProblem.REPEAT,
)
HINT_PROBLEMS = (HintProblem.UNREADABLE, HintProblem.TOO_SHORT, HintProblem.TOO_FEW_WORDS)


def _goal_prompt(level: ConversationLevel) -> str:
    return goal_prompt(
        GoalRequest(
            scenario_title="Buy a Train Ticket",
            scenario_description="Purchase a train ticket at a station.",
            partner_role="You are a ticket agent.",
            languages=LANGUAGES,
            level=level,
            partner_line=PARTNER_LINE,
            learner_line="Hola.",
            earlier_goals=("Say that you want water at nine.",),
        )
    )


def _hint_prompt(level: ConversationLevel) -> str:
    goal = "Say that you want two tickets to Seville for tomorrow morning."
    return hint_prompt(HintRequest(goal, PARTNER_LINE, LANGUAGES, level))


def _rewrites() -> str:
    goals = [rewrite_prompt("PROMPT", "ANSWER", GoalFault(problem)) for problem in GOAL_PROBLEMS]
    hints = [hint_rewrite_prompt("PROMPT", "ANSWER", problem) for problem in HINT_PROBLEMS]
    return "\n---\n".join([*goals, *hints])


def _golden(name: str) -> str:
    return (GOLDEN / f"{name}.txt").read_text(encoding="utf-8")


@pytest.mark.parametrize("level", OTHER_LEVELS)
def test_the_goal_prompt_of_another_level_is_unchanged(level):
    assert _goal_prompt(level) == _golden(f"goal_{level.value}")


@pytest.mark.parametrize("level", OTHER_LEVELS)
def test_the_hint_prompt_of_another_level_is_unchanged(level):
    assert _hint_prompt(level) == _golden(f"hint_{level.value}")


def test_what_the_other_problems_say_is_unchanged():
    assert _rewrites() == _golden("rewrites")
