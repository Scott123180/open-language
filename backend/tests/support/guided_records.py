"""Builders for guided-practice values, so that a test names only what it is about."""

from datetime import UTC, datetime, timedelta

from app.guided_practice.models import AttemptState, GoalStatus
from app.guided_practice.services.storage import (
    AttemptDraft,
    AttemptRecord,
    GoalDetail,
    GoalDraft,
    GoalRecord,
    SavedState,
)
from app.services.storage.base import ConversationRecord, LearnerMessageDraft, StorageProvider

NOW = datetime(2026, 12, 24, 12, 0, tzinfo=UTC)
CHECK_TIME = timedelta(seconds=30)

GOAL = GoalDraft(
    text="Say that you want two tickets for tomorrow morning.",
    details=(GoalDetail("how many", "two tickets"), GoalDetail(None, "tomorrow morning")),
    level="beginner",
)


def typed(content: str) -> LearnerMessageDraft:
    return LearnerMessageDraft(content, "keyboard", None, None)


def attempt_draft(
    attempt_id: str = "first",
    content: str = "Quiero dos billetes.",
    replaces_message_id: int | None = None,
) -> AttemptDraft:
    return AttemptDraft(attempt_id, typed(content), NOW + CHECK_TIME, replaces_message_id)


def goal_record(goal_id: int = 5, **changes) -> GoalRecord:
    fields = {
        "partner_message_id": 1,
        "text": GOAL.text,
        "details": GOAL.details,
        "status": GoalStatus.CURRENT,
        "level": GOAL.level,
        "hints_opened": 0,
        "hints": None,
        "message_id": None,
    }
    return GoalRecord(id=goal_id, **{**fields, **changes})


def attempt_record(state: AttemptState = AttemptState.CHECKING, **changes) -> AttemptRecord:
    fields = {
        "attempt_id": "first",
        "check_number": 1,
        "check_deadline": NOW + CHECK_TIME,
        "goal_id": 5,
        "message": typed("Quiero dos billetes."),
        "missing": (),
        "provider_message": None,
        "replaces_message_id": None,
    }
    return AttemptRecord(state=state, **{**fields, **changes})


def saved_state(**changes) -> SavedState:
    fields = {
        "is_ended": False,
        "last_message_id": None,
        "latest_learner_message_id": None,
        "goals": (),
        "attempt": None,
        "attempt_goal": None,
        "state_number": 0,
        "round": 0,
    }
    return SavedState(**{**fields, **changes})


def new_conversation(storage: StorageProvider, is_guided: bool = True) -> ConversationRecord:
    return storage.create_conversation(
        scenario_id="buy-train-ticket",
        scenario_title="Buy a Train Ticket",
        target_language="es",
        native_language="en",
        llm_model="llama3.1",
        is_guided=is_guided,
    )
