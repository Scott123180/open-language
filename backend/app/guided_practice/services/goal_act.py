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
_FIRST_WORDS = {
    Act.QUESTION: re.compile(
        r"ask\s+(?:(?:him|her|them|(?:the|your)\s+\w+)\s+)?"
        r"(?:what|when|how|if|whether|where|which|who|whose|why)\b",
        re.IGNORECASE,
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
