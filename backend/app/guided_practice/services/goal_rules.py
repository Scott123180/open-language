"""What code checks in a goal before the learner sees it (012 research R11). Pure.

The model writes a goal and names its details. These rules catch what it often gets wrong; a
goal that breaks one is written once more.
"""

import enum
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from types import MappingProxyType

from app.conversation_levels import ConversationLevel
from app.guided_practice.services.storage import GoalDetail

DETAIL_KINDS = (
    "what",
    "who",
    "where",
    "when",
    "how many",
    "how long",
    "how much",
    "why",
    "how",
)
MIN_DETAILS, MAX_DETAILS = 2, 3
BEGINNER_GOAL_MAX_WORDS = 18
MAX_WORDS_BY_LEVEL: Mapping[ConversationLevel, int] = MappingProxyType(
    {ConversationLevel.BEGINNER: BEGINNER_GOAL_MAX_WORDS}
)
REPEAT_SHARE = 0.6
"""Two goals that share this part of their telling words say the same thing."""


def _word_set(words: str) -> frozenset[str]:
    return frozenset(words.split())


_VERBS = _word_set(
    "say ask tell explain describe order request greet thank offer suggest confirm answer agree "
    "accept refuse apologize apologise mention invite complain spell introduce give choose "
    "promise wish"
)
_FILLER_WORDS = _VERBS | _word_set(
    "a an and are at be can could do for from i if in is it like me my of on one or please that "
    "the them they this to want we will with would yes no you your"
)
_WORD = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)*|\d+(?::\d+)?")
_QUOTED = re.compile(r"[\"“”„«»]\s*([^\"“”„«»]+)[\"“”„«»]")
_EDGES = ' \t\n.,;:!?"“”„«»'


class GoalProblem(enum.Enum):
    UNREADABLE = "unreadable"
    NO_VERB = "no_verb"
    TOO_LONG = "too_long"
    TOO_FEW_DETAILS = "too_few_details"
    PRACTICE_LANGUAGE = "practice_language"
    REPEAT = "repeat"


@dataclass(frozen=True)
class _Found:
    """A detail and where the goal says it."""

    detail: GoalDetail
    start: int
    end: int

    def overlaps(self, other: "_Found") -> bool:
        return self.start < other.end and other.start < self.end


def kept_details(goal: str, raw_details: Iterable[str]) -> tuple[GoalDetail, ...]:
    """The details that the goal itself says and that carry meaning, in the goal's order."""
    found = [hit for raw in raw_details if (hit := _find(goal, raw)) is not None]
    kept: list[_Found] = []
    # The longest first, so "a small beer" stays and "beer" inside it goes.
    for hit in sorted(found, key=lambda hit: (hit.start - hit.end, hit.detail.kind is None)):
        if not any(hit.overlaps(other) for other in kept):
            kept.append(hit)
    kept.sort(key=lambda hit: hit.start)
    return tuple(hit.detail for hit in kept[:MAX_DETAILS])


def problem_with(
    goal: str,
    details: tuple[GoalDetail, ...],
    level: ConversationLevel,
    partner_line: str,
    earlier_goals: Iterable[str],
) -> GoalProblem | None:
    """The first rule that the goal breaks, or None if it can be shown."""
    words = _WORD.findall(goal)
    if not words or words[0].casefold() not in _VERBS:
        return GoalProblem.NO_VERB
    if len(goal.split()) > MAX_WORDS_BY_LEVEL.get(level, len(goal)):
        return GoalProblem.TOO_LONG
    if len(details) < MIN_DETAILS:
        return GoalProblem.TOO_FEW_DETAILS
    if _has_practice_language(goal, partner_line):
        return GoalProblem.PRACTICE_LANGUAGE
    if any(_is_repeat(goal, earlier) for earlier in earlier_goals):
        return GoalProblem.REPEAT
    return None


def _find(goal: str, raw: str) -> _Found | None:
    """A detail comes as "when: tomorrow". Without a kind, "at 8:30" is all text."""
    whole = raw.strip(_EDGES)
    kind, _colon, rest = whole.partition(":")
    known_kind = kind.strip().casefold()
    candidates = [GoalDetail(None, whole), GoalDetail(None, rest.strip(_EDGES))]
    if known_kind in DETAIL_KINDS:
        candidates = [GoalDetail(known_kind, rest.strip(_EDGES))]
    return next((hit for detail in candidates if (hit := _locate(goal, detail))), None)


def _locate(goal: str, detail: GoalDetail) -> _Found | None:
    if not _telling_words(detail.text):
        return None
    match = re.search(rf"(?<!\w){re.escape(detail.text)}(?!\w)", goal, re.IGNORECASE)
    return None if match is None else _Found(detail, match.start(), match.end())


def _telling_words(text: str) -> frozenset[str]:
    return frozenset(word.casefold() for word in _WORD.findall(text)) - _FILLER_WORDS


def _has_practice_language(goal: str, partner_line: str) -> bool:
    """Names are capitalised, so only lower-case words can give the practice language away."""
    has_foreign_letter = any(
        word[0].islower() and not word.replace("’", "'").isascii() for word in _WORD.findall(goal)
    )
    has_quoted_word = any(quoted[0].islower() for quoted in _QUOTED.findall(goal))
    return has_foreign_letter or has_quoted_word or _copies_two_words(goal, partner_line)


def _copies_two_words(goal: str, partner_line: str) -> bool:
    words = _WORD.findall(goal)
    line = [word.casefold() for word in _WORD.findall(partner_line)]
    pairs_of_line = set(zip(line, line[1:], strict=False))
    return any(
        pair in pairs_of_line and pair[0].islower() and pair[1].islower()
        for pair in zip(words, words[1:], strict=False)
    )


def _is_repeat(goal: str, earlier: str) -> bool:
    words, earlier_words = _telling_words(goal), _telling_words(earlier)
    everything = words | earlier_words
    return bool(everything) and len(words & earlier_words) / len(everything) >= REPEAT_SHARE
