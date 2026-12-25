"""An attempt: kept apart, checked with no lock held, and then joined or judged (data-model §5)."""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta

from app.guided_practice.models import AttemptState
from app.guided_practice.services.meaning_check import MeaningCheck, MeaningQuestion
from app.guided_practice.services.practice import GuidedPractice
from app.guided_practice.services.state import PracticeState
from app.guided_practice.services.storage import (
    AttemptDraft,
    AttemptRecord,
    CheckResult,
    GuidedStorage,
)
from app.practice_languages import ConversationLanguages
from app.services.llm.base import LLMError
from app.services.storage.base import LearnerMessageDraft


@dataclass(frozen=True)
class SentAttempt:
    """What the client sends, with the round it last knew."""

    attempt_id: str
    round: int
    message: LearnerMessageDraft
    replaces_message_id: int | None = None

    def due_at(self, check_deadline: datetime) -> AttemptDraft:
        return AttemptDraft(self.attempt_id, self.message, check_deadline, self.replaces_message_id)


@dataclass(frozen=True)
class CheckTime:
    """The clock, and how long a check may take from the moment of the send (FR-062)."""

    clock: Callable[[], datetime]
    limit: timedelta

    def deadline(self) -> datetime:
        return self.clock() + self.limit


class GuidedAttempts:
    def __init__(
        self,
        practice: GuidedPractice,
        storage: GuidedStorage,
        meaning: MeaningCheck,
        check_time: CheckTime,
    ) -> None:
        self._practice = practice
        self._storage = storage
        self._meaning = meaning
        self._check_time = check_time

    def send(
        self, conversation_id: int, sent: SentAttempt, languages: ConversationLanguages
    ) -> PracticeState:
        """Check the attempt and return the state it led to.

        Raises what `GuidedStorage.store_attempt` raises for an attempt that is refused.
        """
        draft = sent.due_at(self._check_time.deadline())
        attempt = self._storage.store_attempt(conversation_id, draft, sent.round)
        return self._judged(conversation_id, attempt, languages)

    def check_again(
        self, conversation_id: int, attempt_id: str, languages: ConversationLanguages
    ) -> PracticeState:
        """Retry after a failed check, with a new time limit. Any other attempt is left alone."""
        deadline = self._check_time.deadline()
        attempt = self._storage.restart_check(conversation_id, attempt_id, deadline)
        return self._judged(conversation_id, attempt, languages)

    def _judged(
        self,
        conversation_id: int,
        attempt: AttemptRecord | None,
        languages: ConversationLanguages,
    ) -> PracticeState:
        if attempt is None:
            return self._practice.read(conversation_id)
        result = self._result_of(conversation_id, attempt, languages)
        if result is None:
            joined = self._storage.join(conversation_id, attempt.check)
            return self._practice.finish_join(conversation_id, joined)
        self._storage.save_check_result(conversation_id, attempt.check, result)
        return self._practice.read(conversation_id)

    def _result_of(
        self, conversation_id: int, attempt: AttemptRecord, languages: ConversationLanguages
    ) -> CheckResult | None:
        goal = self._storage.get_goal(conversation_id, attempt.goal_id)
        try:
            return self._meaning.check(MeaningQuestion(goal, attempt.message.content, languages))
        except LLMError as exc:
            return CheckResult(AttemptState.FAILED, provider_message=exc.user_message)
