"""012 T009: one streamed reply at a time per conversation (012 research R8, 007 R12)."""

import pytest

from app.conversation_turns import TurnLocks


def test_a_free_conversation_can_be_acquired():
    assert TurnLocks().try_acquire(57) is not None


def test_a_held_conversation_cannot_be_acquired_again():
    locks = TurnLocks()
    held = locks.try_acquire(57)

    assert held is not None
    assert locks.try_acquire(57) is None


def test_releasing_frees_the_conversation():
    locks = TurnLocks()

    with locks.try_acquire(57):
        pass

    assert locks.try_acquire(57) is not None


def test_different_conversations_do_not_block_each_other():
    locks = TurnLocks()
    locks.try_acquire(57)

    assert locks.try_acquire(58) is not None


def test_the_lock_is_released_when_the_guarded_block_raises():
    locks = TurnLocks()

    with pytest.raises(RuntimeError), locks.try_acquire(57):
        raise RuntimeError("the reply failed")

    assert locks.try_acquire(57) is not None


def test_a_conversation_reports_whether_a_reply_is_in_progress():
    locks = TurnLocks()

    with locks.try_acquire(57):
        assert locks.is_held(57) is True

    assert locks.is_held(57) is False
