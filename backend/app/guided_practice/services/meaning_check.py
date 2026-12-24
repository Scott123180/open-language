"""Whether an attempt says what its goal asked for (012 research R9)."""

from abc import ABC, abstractmethod
from dataclasses import dataclass

from app.guided_practice.services.storage import CheckResult, GoalRecord
from app.practice_languages import ConversationLanguages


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


class AcceptEveryAttempt(MeaningCheck):
    """Stands in until the real check is built (012 T123): in doubt, an attempt is accepted."""

    def check(self, question: MeaningQuestion) -> CheckResult | None:
        return None
