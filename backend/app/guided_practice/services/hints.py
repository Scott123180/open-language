"""The hints of a goal: made together at the first press, then opened one by one."""

from abc import ABC, abstractmethod
from functools import partial

from app.conversation_levels import ConversationLevel
from app.guided_practice.prompts import HintRequest
from app.guided_practice.services.hint_writer import HintWriter
from app.guided_practice.services.once_per_key import OncePerKey
from app.guided_practice.services.practice import GuidedPractice
from app.guided_practice.services.state import PracticeState
from app.guided_practice.services.storage import (
    GoalHints,
    GoalRecord,
    GuidedStorage,
    require_goal,
)
from app.practice_languages import ConversationLanguages
from app.services.storage.base import StorageProvider

HINTS_KEY = "hints"


class HintComposer(ABC):
    @abstractmethod
    def compose(self, conversation_id: int, goal: GoalRecord) -> GoalHints:
        """All three hints for this goal."""
        ...


class ConversationHintComposer(HintComposer):
    """Gathers the goal, the line it answers and the level it was written for."""

    def __init__(self, conversations: StorageProvider, writer: HintWriter) -> None:
        self._conversations = conversations
        self._writer = writer

    def compose(self, conversation_id: int, goal: GoalRecord) -> GoalHints:
        conversation = self._conversations.get_conversation(conversation_id)
        lines = {m.id: m.content for m in self._conversations.get_messages(conversation_id)}
        request = HintRequest(
            goal=goal.text,
            partner_line=lines.get(goal.partner_message_id),
            languages=ConversationLanguages.of(
                conversation.target_language, conversation.native_language
            ),
            level=ConversationLevel(goal.level),
        )
        return self._writer.write(request)


class GuidedHints:
    def __init__(
        self,
        practice: GuidedPractice,
        storage: GuidedStorage,
        composer: HintComposer,
        once: OncePerKey,
    ) -> None:
        self._practice = practice
        self._storage = storage
        self._composer = composer
        self._once = once

    def open(self, conversation_id: int, goal_id: int, opened: int) -> PracticeState:
        """Open hints up to `opened`, if the learner can still see this goal."""
        goal = require_goal(self._storage, conversation_id, goal_id)
        state = self._practice.read(conversation_id)
        if goal_id not in {shown.id for shown in (state.goal, state.answered_goal) if shown}:
            return state
        self._once.run(
            (HINTS_KEY, goal_id),
            read=partial(self._saved_hints, conversation_id, goal_id),
            make=partial(self._make, conversation_id, goal),
        )
        self._storage.open_hints(conversation_id, goal_id, opened)
        return self._practice.read(conversation_id)

    def _saved_hints(self, conversation_id: int, goal_id: int) -> GoalHints | None:
        goal = self._storage.get_goal(conversation_id, goal_id)
        return None if goal is None else goal.hints

    def _make(self, conversation_id: int, goal: GoalRecord) -> GoalHints | None:
        hints = self._composer.compose(conversation_id, goal)
        return self._storage.save_hints(conversation_id, goal.id, hints)
