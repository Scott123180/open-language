"""The goal for the partner's last line, and another one in its place (Something else).

Each is made once, and thrown away if it comes too late.
"""

from abc import ABC, abstractmethod
from functools import partial

from app.conversation_levels import ConversationLevel
from app.guided_practice.prompts import GoalRequest
from app.guided_practice.services.goal_writer import GoalWriter
from app.guided_practice.services.once_per_key import OncePerKey
from app.guided_practice.services.practice import GuidedPractice
from app.guided_practice.services.state import PracticeState
from app.guided_practice.services.storage import (
    AttemptPendingError,
    GoalDraft,
    GuidedStorage,
    SavedState,
    require_goal,
)
from app.practice_languages import ConversationLanguages
from app.services.scenario.base import ScenarioProvider
from app.services.scenario.context import resolve_scenario_context
from app.services.storage.base import StorageProvider

GOAL_KEY = "goal"
SWAP_KEY = "swap"


class GoalComposer(ABC):
    @abstractmethod
    def compose(self, conversation_id: int, saved: SavedState) -> GoalDraft | None:
        """A goal for the last line in `saved`; None if that line has been withdrawn since."""
        ...


class ScenarioGoalComposer(GoalComposer):
    """Gathers the scene, the last lines and the learner's level for the writer."""

    def __init__(
        self,
        conversations: StorageProvider,
        scenarios: ScenarioProvider,
        writer: GoalWriter,
        level: ConversationLevel,
    ) -> None:
        self._conversations = conversations
        self._scenarios = scenarios
        self._writer = writer
        self._level = level

    def compose(self, conversation_id: int, saved: SavedState) -> GoalDraft | None:
        lines = {m.id: m.content for m in self._conversations.get_messages(conversation_id)}
        if saved.last_message_id not in lines:
            return None
        conversation = self._conversations.get_conversation(conversation_id)
        description, role = resolve_scenario_context(conversation, self._scenarios)
        request = GoalRequest(
            scenario_title=conversation.scenario_title,
            scenario_description=description,
            partner_role=role,
            languages=ConversationLanguages.of(
                conversation.target_language, conversation.native_language
            ),
            level=self._level,
            partner_line=lines[saved.last_message_id],
            learner_line=lines.get(saved.latest_learner_message_id),
            earlier_goals=tuple(goal.text for goal in saved.goals),
        )
        return self._writer.write(request)


class GuidedGoals:
    def __init__(
        self,
        practice: GuidedPractice,
        storage: GuidedStorage,
        composer: GoalComposer,
        once: OncePerKey,
    ) -> None:
        self._practice = practice
        self._storage = storage
        self._composer = composer
        self._once = once

    def prepare(self, conversation_id: int) -> PracticeState:
        """Make the goal that is due, if any, and return the state as it is afterwards."""
        state = self._practice.read(conversation_id)
        line_id = state.line_without_goal
        if line_id is None:
            return state
        return self._once.run(
            (GOAL_KEY, line_id),
            read=partial(self._state_unless_due, conversation_id, line_id),
            make=partial(self._make, conversation_id, line_id, state.saved),
        )

    def _state_unless_due(self, conversation_id: int, line_id: int) -> PracticeState | None:
        """None if this line still needs its goal. A newer line is asked for on its own."""
        state = self._practice.read(conversation_id)
        return None if state.line_without_goal == line_id else state

    def _make(self, conversation_id: int, line_id: int, saved: SavedState) -> PracticeState:
        """Always a state, also when the goal came too late and was not saved."""
        goal = self._composer.compose(conversation_id, saved)
        if goal is not None:
            self._storage.save_goal(conversation_id, line_id, goal)
        return self._practice.read(conversation_id)

    def swap(self, conversation_id: int, goal_id: int) -> PracticeState:
        """Something else: another goal for the same line. A failure keeps the goal that shows."""
        require_goal(self._storage, conversation_id, goal_id)
        state = self._practice.read(conversation_id)
        if not state.shows(goal_id):
            return state
        if state.attempt is not None:
            raise AttemptPendingError("Finish this attempt first.")
        return self._once.run(
            (SWAP_KEY, goal_id),
            read=partial(self._state_if_moved_on, conversation_id, goal_id, state.saved.round),
            make=partial(self._make_other, conversation_id, goal_id, state.saved),
        )

    def _state_if_moved_on(
        self, conversation_id: int, goal_id: int, round_number: int
    ) -> PracticeState | None:
        """None while the swap is still wanted: a goal made for nobody would only cost time."""
        state = self._practice.read(conversation_id)
        is_wanted = (
            state.shows(goal_id) and state.attempt is None and state.saved.round == round_number
        )
        return None if is_wanted else state

    def _make_other(self, conversation_id: int, goal_id: int, saved: SavedState) -> PracticeState:
        """The goal that shows is among the earlier ones in `saved`, so it is not made again."""
        goal = self._composer.compose(conversation_id, saved)
        if goal is not None:
            self._storage.swap_goal(conversation_id, goal_id, goal, saved.round)
        return self._practice.read(conversation_id)
