"""HintWriter: one structured call makes all three hints, and one more may repair it (R12)."""

import json
import logging

from app.conversation_levels import ConversationLevel
from app.guided_practice.prompts import HINT_SCHEMA, HintRequest, hint_prompt, hint_rewrite_prompt
from app.guided_practice.services.answers import UnusableAnswerError
from app.guided_practice.services.goal_rules import LEVELS_OF_ONE_SENTENCE
from app.guided_practice.services.hint_rules import (
    HintProblem,
    has_several_sentences,
    kept_pairs,
    problem_with_hints,
    start_of,
)
from app.guided_practice.services.storage import GoalHints
from app.services.llm.base import ChatMessage, LLMError, StructuredLLMProvider

USER_ROLE = "user"

logger = logging.getLogger(__name__)


class HintWriter:
    def __init__(self, structured_llm: StructuredLLMProvider) -> None:
        self._llm = structured_llm

    def write(self, request: HintRequest) -> GoalHints:
        """Raises LLMError, or UnusableAnswerError after the second try."""
        prompt = hint_prompt(request)
        answer = self._ask(prompt)
        first = _hints_or_problem(answer)
        if isinstance(first, HintProblem):
            return self._second_try(hint_rewrite_prompt(prompt, answer, first))
        problem = _problem_with_length(first, request.level)
        if problem is None:
            return first
        return self._shorter(hint_rewrite_prompt(prompt, answer, problem), first)

    def _second_try(self, prompt: str) -> GoalHints:
        result = _hints_or_problem(self._ask(prompt))
        if isinstance(result, HintProblem):
            raise UnusableAnswerError(f"No usable hints, last because: {result.value}")
        return result

    def _shorter(self, prompt: str, first: GoalHints) -> GoalHints:
        """The first hints can be used, so a second try that fails never costs the learner them."""
        try:
            return self._second_try(prompt)
        except (LLMError, UnusableAnswerError) as error:
            logger.warning("Keeping hints of several sentences: %s", error)
            return first

    def _ask(self, prompt: str) -> str:
        return self._llm.chat_json([ChatMessage(USER_ROLE, prompt)], HINT_SCHEMA)


def _problem_with_length(hints: GoalHints, level: ConversationLevel) -> HintProblem | None:
    is_too_long = level in LEVELS_OF_ONE_SENTENCE and has_several_sentences(hints.phrase)
    return HintProblem.SEVERAL_SENTENCES if is_too_long else None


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
