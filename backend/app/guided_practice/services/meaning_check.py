"""Whether an attempt says what its goal asked for (012 research R9)."""

import json
import re
import unicodedata
from abc import ABC, abstractmethod
from collections.abc import Collection
from dataclasses import dataclass

from app.guided_practice.check_prompt import CheckRequest, check_prompt, check_schema
from app.guided_practice.models import AttemptState
from app.guided_practice.services.goal_act import ACT, Act, act_of
from app.guided_practice.services.storage import CheckResult, GoalDetail, GoalRecord
from app.practice_languages import ConversationLanguages
from app.services.llm.base import ChatMessage, StructuredLLMProvider

USER_ROLE = "user"
KEY_MAX_LENGTH = 64
"""With letters, digits and underscores only, a key is a legal property name for every provider."""
UNNAMED_KEY = "detail"
_NOT_FOR_KEYS = re.compile(r"[^a-z0-9]+")


@dataclass(frozen=True)
class MeaningQuestion:
    goal: GoalRecord
    said: str
    languages: ConversationLanguages


class MeaningCheck(ABC):
    @abstractmethod
    def check(self, question: MeaningQuestion) -> CheckResult | None:
        """What stopped the meaning from coming across; None if it did.

        Raises LLMError when the provider fails, which is never the learner's miss.
        """
        ...


class StructuredMeaningCheck(MeaningCheck):
    """Asks a model one yes or no for each part of the goal. Only a clear no counts as one."""

    def __init__(self, structured_llm: StructuredLLMProvider) -> None:
        self._llm = structured_llm

    def check(self, question: MeaningQuestion) -> CheckResult | None:
        request = _request_for(question)
        messages = [ChatMessage(USER_ROLE, check_prompt(request))]
        denied = _denied_keys(self._llm.chat_json(messages, check_schema(request)))
        if denied is None:
            return CheckResult(AttemptState.FAILED)
        if request.language_key in denied:
            return CheckResult(AttemptState.NATIVE)
        missing = _missing_parts(request, denied)
        return CheckResult(AttemptState.MISSED, missing) if missing else None


def _request_for(question: MeaningQuestion) -> CheckRequest:
    found = act_of(question.goal.text)
    language_key = f"in_{_plain(question.languages.target_name)}"
    taken = {language_key, *(act.value for act in Act)}
    return CheckRequest(
        goal=question.goal.text,
        said=question.said,
        languages=question.languages,
        detail_keys=_detail_keys(question.goal.details, taken),
        act=None if found is None else found.act,
        language_key=language_key,
    )


def _detail_keys(details: tuple[GoalDetail, ...], taken: set[str]) -> dict[str, str]:
    keys: dict[str, str] = {}
    for detail in details:
        keys[_unique_key(detail.text, taken | keys.keys())] = detail.text
    return keys


def _unique_key(text: str, taken: Collection[str]) -> str:
    plain = _plain(text)
    key, number = plain[:KEY_MAX_LENGTH], 2
    while key in taken:
        ending = f"_{number}"
        key, number = plain[: KEY_MAX_LENGTH - len(ending)] + ending, number + 1
    return key


def _plain(text: str) -> str:
    """ "a café, at 8:30" becomes "a_cafe_at_8_30"."""
    letters = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return _NOT_FOR_KEYS.sub("_", letters).strip("_") or UNNAMED_KEY


def _denied_keys(answer: str) -> frozenset[str] | None:
    """The keys answered with a no; None if the answer cannot be read."""
    try:
        verdicts = json.loads(answer)
    except json.JSONDecodeError:
        return None
    if not isinstance(verdicts, dict):
        return None
    return frozenset(key for key, verdict in verdicts.items() if verdict is False)


def _missing_parts(request: CheckRequest, denied: frozenset[str]) -> tuple[int | str, ...]:
    details = [index for index, key in enumerate(request.detail_keys) if key in denied]
    is_act_missing = request.act is not None and request.act.value in denied
    return (*details, ACT) if is_act_missing else tuple(details)
