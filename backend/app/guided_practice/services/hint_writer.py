"""HintWriter: one structured call makes all three hints, and one more may repair it (R12)."""

import json

from app.guided_practice.prompts import HINT_SCHEMA, HintRequest, hint_prompt, hint_rewrite_prompt
from app.guided_practice.services.answers import UnusableAnswerError
from app.guided_practice.services.hint_rules import (
    HintProblem,
    kept_pairs,
    problem_with_hints,
    start_of,
)
from app.guided_practice.services.storage import GoalHints
from app.services.llm.base import ChatMessage, StructuredLLMProvider

HINT_WRITING_ATTEMPTS = 2
USER_ROLE = "user"


class HintWriter:
    def __init__(self, structured_llm: StructuredLLMProvider) -> None:
        self._llm = structured_llm

    def write(self, request: HintRequest) -> GoalHints:
        """Raises LLMError at once, or UnusableAnswerError after the last try."""
        first_prompt = prompt = hint_prompt(request)
        for _attempt in range(HINT_WRITING_ATTEMPTS):
            answer = self._llm.chat_json([ChatMessage(USER_ROLE, prompt)], HINT_SCHEMA)
            result = _hints_or_problem(answer)
            if isinstance(result, GoalHints):
                return result
            prompt = hint_rewrite_prompt(first_prompt, answer, result)
        raise UnusableAnswerError(f"No usable hints, last because: {result.value}")


def _hints_or_problem(answer: str) -> GoalHints | HintProblem:
    read = _read(answer)
    if read is None:
        return HintProblem.UNREADABLE
    phrase, pairs = read
    words = kept_pairs(phrase, pairs)
    return problem_with_hints(phrase, words) or GoalHints(words, start_of(phrase), phrase)


def _read(answer: str) -> tuple[str, list[tuple[str, str]]] | None:
    try:
        parsed = json.loads(answer)
        phrase = parsed["phrase"]
        pairs = [(pair["word"], pair["meaning"]) for pair in parsed["words"]]
    except (json.JSONDecodeError, KeyError, TypeError):
        return None
    if not all(isinstance(text, str) for text in (phrase, *(t for pair in pairs for t in pair))):
        return None
    return " ".join(phrase.split()), pairs
