"""GoalWriter: one structured call writes a goal, and one more may repair it (research R11)."""

import json

from app.guided_practice.prompts import GOAL_SCHEMA, GoalRequest, goal_prompt, rewrite_prompt
from app.guided_practice.services.answers import UnusableAnswerError
from app.guided_practice.services.goal_rules import (
    GoalFault,
    GoalProblem,
    kept_details,
    problem_with,
    repeated_goal,
)
from app.guided_practice.services.storage import GoalDraft
from app.services.llm.base import ChatMessage, StructuredLLMProvider

GOAL_WRITING_ATTEMPTS = 2
USER_ROLE = "user"


class GoalWriter:
    def __init__(self, structured_llm: StructuredLLMProvider) -> None:
        self._llm = structured_llm

    def write(self, request: GoalRequest) -> GoalDraft:
        """Raises LLMError at once, or UnusableAnswerError after the last try."""
        first_prompt = prompt = goal_prompt(request)
        for _attempt in range(GOAL_WRITING_ATTEMPTS):
            answer = self._llm.chat_json([ChatMessage(USER_ROLE, prompt)], GOAL_SCHEMA)
            result = _goal_or_fault(answer, request)
            if isinstance(result, GoalDraft):
                return result
            prompt = rewrite_prompt(first_prompt, answer, result)
        raise UnusableAnswerError(f"No usable goal, last because: {result.problem.value}")


def _goal_or_fault(answer: str, request: GoalRequest) -> GoalDraft | GoalFault:
    read = _read(answer)
    if read is None:
        return GoalFault(GoalProblem.UNREADABLE)
    text, raw_details = read
    details = kept_details(text, raw_details)
    problem = problem_with(
        text, details, request.level, request.partner_line, request.earlier_goals
    )
    if problem is not None:
        is_repeat = problem == GoalProblem.REPEAT
        return GoalFault(problem, repeated_goal(text, request.earlier_goals) if is_repeat else None)
    return GoalDraft(text, details, request.level.value)


def _read(answer: str) -> tuple[str, list[str]] | None:
    try:
        parsed = json.loads(answer)
        goal, details = parsed["goal"], parsed["details"]
    except (json.JSONDecodeError, KeyError, TypeError):
        return None
    if not isinstance(goal, str) or not isinstance(details, list):
        return None
    if not all(isinstance(detail, str) for detail in details):
        return None
    return " ".join(goal.split()), details
