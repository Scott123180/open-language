"""012 T082: who makes a goal when several requests ask, over a storage that changes meanwhile."""

import pytest

from app.guided_practice.services.goals import GuidedGoals
from app.guided_practice.services.once_per_key import OncePerKey
from app.guided_practice.services.practice import GuidedPractice
from app.guided_practice.services.state import NextStep
from tests.support.guided_records import GOAL, NOW, saved_state

CHAT_ID = 1


class ChangingStorage:
    """Answers each read with the next saved state, as if others wrote in between."""

    def __init__(self, *states) -> None:
        self._states = list(states)
        self.saved_for: list[int] = []

    def read_state(self, conversation_id):
        return self._states.pop(0)

    def save_goal(self, conversation_id, partner_message_id, goal):
        self.saved_for.append(partner_message_id)


class CountingComposer:
    def __init__(self) -> None:
        self.calls = 0

    def compose(self, conversation_id, saved):
        self.calls += 1
        return GOAL


@pytest.fixture
def composer() -> CountingComposer:
    return CountingComposer()


def _prepare(storage, composer):
    practice = GuidedPractice(storage, lambda: NOW, discard_speech=lambda _message_ids: None)
    goals = GuidedGoals(practice, storage, composer, OncePerKey())
    return goals.prepare(CHAT_ID)


def test_a_request_that_waited_makes_no_goal_for_a_newer_line(composer):
    """It asked about one line. The client asks again for the newer one."""
    storage = ChangingStorage(saved_state(last_message_id=1), saved_state(last_message_id=2))

    state = _prepare(storage, composer)

    assert (state.next_step, composer.calls) == (NextStep.GOAL, 0)


def test_a_goal_that_is_thrown_away_still_answers_with_the_state(composer):
    line = saved_state(last_message_id=1)
    storage = ChangingStorage(line, line, saved_state(last_message_id=1, is_ended=True))

    state = _prepare(storage, composer)

    assert (state.next_step, composer.calls) == (NextStep.NONE, 1)
    assert storage.saved_for == [1]
