"""What the learner is told about an attempt that did not join, and what is marked in the goal.

The words are all built here, never by a model (012 contracts/api.md §5). Pure.
"""

import re
from collections.abc import Iterable
from dataclasses import dataclass

from app.guided_practice.models import AttemptState
from app.guided_practice.services.goal_act import ACT, Act, act_of
from app.guided_practice.services.goal_rules import span_of
from app.guided_practice.services.storage import AttemptRecord, GoalDetail, GoalRecord
from app.practice_languages import ConversationLanguages

NOT_ACROSS = "Not yet. This goal did not come across."
CHECK_FAILED = "Your meaning could not be checked. Your words are kept."
MAYBE_MISHEARD = "It may also have been misheard."
_YES_OR_NO = {Act.YES: "yes", Act.NO: "no"}


@dataclass(frozen=True)
class Mark:
    """A range of characters in the goal's text."""

    start: int
    end: int


def feedback_for(
    goal: GoalRecord,
    attempt: AttemptRecord,
    state: AttemptState,
    languages: ConversationLanguages,
) -> str | None:
    """None while the attempt is being checked."""
    if state == AttemptState.CHECKING:
        return None
    if state == AttemptState.FAILED:
        return " ".join(filter(None, (CHECK_FAILED, attempt.provider_message)))
    is_native = state == AttemptState.NATIVE
    reason = _use_the_language(languages) if is_native else _what_was_missed(goal, attempt)
    return f"{reason} {MAYBE_MISHEARD}" if attempt.message.is_low_confidence else reason


def marks_for(goal: GoalRecord, attempt: AttemptRecord, state: AttemptState) -> tuple[Mark, ...]:
    """The missing parts of a miss, or the whole goal if nothing came across."""
    if state != AttemptState.MISSED:
        return ()
    if _is_nothing_across(goal, attempt):
        return (Mark(0, len(goal.text)),)
    spans = [span_of(goal.text, detail.text) for detail in _missing_details(goal, attempt)]
    if ACT in attempt.missing and (act := act_of(goal.text)) is not None:
        spans.append((act.start, act.end))
    return _without_overlaps(Mark(*span) for span in spans if span is not None)


def _use_the_language(languages: ConversationLanguages) -> str:
    return (
        f"That was in {languages.native_name}. Try it in {languages.target_name}. A hint can help."
    )


def _what_was_missed(goal: GoalRecord, attempt: AttemptRecord) -> str:
    if _is_nothing_across(goal, attempt):
        return NOT_ACROSS
    parts = [_named(detail) for detail in _missing_details(goal, attempt)]
    act = act_of(goal.text) if ACT in attempt.missing else None
    if act is not None and act.act == Act.QUESTION:
        rest = [f"say {', or '.join(parts)}"] if parts else []
        return f"Nearly. You didn't {', or '.join(['ask a question', *rest])}."
    answer = [] if act is None else [_YES_OR_NO[act.act]]
    return f"Nearly. You didn't say {', or '.join([*answer, *parts])}."


def _named(detail: GoalDetail) -> str:
    if detail.kind is None:
        return f'"{detail.text}"'
    starts_with_kind = re.match(rf"{re.escape(detail.kind)}\b", detail.text, re.IGNORECASE)
    if starts_with_kind is not None:
        return detail.kind + detail.text[starts_with_kind.end() :]
    return f"{detail.kind}: {detail.text}"


def _missing_details(goal: GoalRecord, attempt: AttemptRecord) -> list[GoalDetail]:
    return [detail for index, detail in enumerate(goal.details) if index in attempt.missing]


def _is_nothing_across(goal: GoalRecord, attempt: AttemptRecord) -> bool:
    return len(_missing_details(goal, attempt)) == len(goal.details)


def _without_overlaps(marks: Iterable[Mark]) -> tuple[Mark, ...]:
    """In the goal's order. "Ask what" and "what time" become one mark."""
    joined: list[Mark] = []
    for mark in sorted(marks, key=lambda mark: mark.start):
        if joined and mark.start < joined[-1].end:
            mark = Mark(joined[-1].start, max(joined.pop().end, mark.end))
        joined.append(mark)
    return tuple(joined)
