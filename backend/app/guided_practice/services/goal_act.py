"""What a goal asks the learner to do besides giving its details (012 research R9). Pure.

"Ask what time the train leaves" and "Say that you want the train" can share every detail, so
the act is read from the goal's first words.
"""

import enum
import re
from dataclasses import dataclass

ACT = "act"
"""Stands for the act among the missing parts of an attempt, beside the indexes of details."""


class Act(enum.Enum):
    QUESTION = "asks_a_question"
    YES = "says_yes"
    NO = "says_no"


@dataclass(frozen=True)
class GoalAct:
    act: Act
    start: int
    end: int
    """Where the goal says it, in characters."""


_AFTER_YES_OR_NO = r"(?=\s*(?:[,.;:!]|$)|\s+(?:and|but|because|to|please)\b)"
_PREPOSITION = r"(?:about|at|by|for|from|in|of|on|since|to|until|with)\b"
_QUESTION_WORD = r"(?:what|when|how|if|whether|where|which|who|whom|whose|why)\b"
_NAMED_PERSON = rf"(?:a|an|the|your)(?:\s+(?!{_PREPOSITION}|{_QUESTION_WORD})\w+){{1,3}}"
"""Neither of these inside, so in "Ask the waiter for water when…" nobody is asked "when"."""
_THEIR_PLACE = r"(?:\s+(?:at|behind|in)\s+(?:the|your)\s+\w+)?"
_PERSON = rf"(?:him|her|them|{_NAMED_PERSON}{_THEIR_PLACE}|(?-i:[A-Z])\w+)"
_WHO_THEY_ARE = r"(?:(?:who|whom|whose)\b.*\b(?:for|to)|which\b.*\bfor)\b"
"""As in "Ask the waiter who served you for the bill". It may be a question after all, but a
question that is missed costs less than a right answer that is refused (FR-054)."""
_ASKED_PERSON = rf"{_PERSON}\s+(?!{_WHO_THEY_ARE})"
_LEADING_PREPOSITION = rf"(?:for\s+(?=how\b)|(?!for\b){_PREPOSITION}\s+)"
"""Not "for what you left at the desk", which is a thing to ask for."""
_FIRST_WORDS = {
    Act.QUESTION: re.compile(
        rf"ask\s+(?:{_ASKED_PERSON})?{_LEADING_PREPOSITION}?{_QUESTION_WORD}", re.IGNORECASE
    ),
    Act.YES: re.compile(rf"say\s+yes\b{_AFTER_YES_OR_NO}", re.IGNORECASE),
    Act.NO: re.compile(rf"say\s+no\b{_AFTER_YES_OR_NO}", re.IGNORECASE),
}


def act_of(goal: str) -> GoalAct | None:
    """None for most goals, as for "Say that…" and "Ask for…"."""
    for act, first_words in _FIRST_WORDS.items():
        found = first_words.match(goal)
        if found is not None:
            return GoalAct(act, found.start(), found.end())
    return None
