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
LEVELS_OF_ONE_SENTENCE = frozenset({ConversationLevel.BEGINNER})
"""Where a goal must be sayable in one short sentence (FR-038)."""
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
    "the them they this to want we will with would yes no you your "
    "know need needs wants have has had get what which who where when why how "
    "i'd i'll i'm it's that's you'd you'll you're you've"
)
_MEASURING_WORDS = _word_set("time much many long")
"""They tell nothing apart in two questions, but "what time" is a detail worth asking for."""

_QUESTIONS: Mapping[str, re.Pattern[str]] = MappingProxyType(
    {
        "when": re.compile(r"\b(?:when|what time)\b", re.IGNORECASE),
        "how much": re.compile(r"\bhow much\b|\bwhat\b.*\b(?:costs?|price)\b", re.IGNORECASE),
        "what": re.compile(r"\bwhich\b|\bwhat\b(?! time\b|.*\b(?:costs?|price)\b)", re.IGNORECASE),
        "how many": re.compile(r"\bhow many\b", re.IGNORECASE),
        "how long": re.compile(r"\bhow long\b", re.IGNORECASE),
        "how": re.compile(r"\bhow\b(?! (?:much|many|long)\b)", re.IGNORECASE),
        "where": re.compile(r"\bwhere\b", re.IGNORECASE),
        "who": re.compile(r"\bwho\b", re.IGNORECASE),
        "why": re.compile(r"\bwhy\b", re.IGNORECASE),
        "if": re.compile(r"^ask (?:(?:the|your) \w+ )?(?:if|whether)\b", re.IGNORECASE),
    }
)
"""What a goal asks, however it says so: "what time" is "when". "Ask for" asks nothing here."""

_JOINT = r"(?:[.;!?]|,? (?:and|but|then)\b)(?: (?:then|also|please)\b)* "
_STATED_YOUR = r"(?<!thank )(?<!greet )(?<! to )(?<! for )(?<! with )your\b"
"""As in "Say your name". In "Greet your neighbour" or "Say hello to your waiter" it is a person."""
_OPENING_WORD = rf"(?!that\b|(?<!thank )you\b|{_STATED_YOUR})[^\s,.;!?]+"
_SHORT_OPENING = rf"\w+(?:,? {_OPENING_WORD}){{0,4}}"
"""As in "Say hello to the waiter, and ask for…": "Hello, a table, please" is one sentence. With
"that" or "you", or with "your" for what is stated, it is a statement, however short."""
_ONE_PLAN = r"[^,.;!?]* to \w+(?: \w+){0,2} and ask about\b"
"""As in "Say that you want to come in and ask about the job"."""
_STATEMENT_AND_QUESTION = re.compile(
    rf"^(?!ask\b|{_SHORT_OPENING}{_JOINT}ask\b|{_ONE_PLAN}).+?{_JOINT}ask\b", re.IGNORECASE
)
_QUESTION_AND_STATEMENT = re.compile(
    rf"^ask\b.+?{_JOINT}(?:(?:say|explain|mention) (?:that|you|your)\b"
    r"|tell (?:him|her|them|(?:the|your) \w+)\b)",
    re.IGNORECASE,
)
"""Not "Ask them to come and tell you the price" or "to look and say what is wrong"."""

_COLOURS = _word_set(
    "beige black blue brown gold golden gray green grey orange pink purple red silver white yellow"
)
"""A red shirt and a blue one are two goals, though most of their words are the same."""

_ENGLISH_WITH_ACCENTS = _word_set(
    "brûlée café cafés canapé canapés château châteaux cliché clichés consommé crème crêpe crêpes "
    "croûton croûtons crudités décor éclair éclairs entrée entrées façade façades fête fiancé "
    "fiancée fiancés flambé fraîche gruyère jalapeño jalapeños matinée naïve pâté pâtés piñata "
    "piñatas purée purées résumé résumés rosé rosés sauté sautéed soufflé soufflés"
)
"""Common English words. As Spanish or Italian they give little away, so they may stay."""
_WORD = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)*|\d+(?::\d+)?")
_QUOTED = re.compile(r"[\"“”„«»]\s*([^\"“”„«»]+)[\"“”„«»]")
_SINGLE_QUOTED = re.compile(r"(?<!\w)['‘](\w.*?)['’](?!\w)")
"""An apostrophe follows a letter ("o'clock", "friends'"), so it never opens a quotation."""
_EDGES = ' \t\n.,;:!?"“”„«»'


_PREPOSITION_SAID_BY_KIND: Mapping[str, re.Pattern[str]] = MappingProxyType(
    {
        "where": re.compile(r"^(?:to|at|in|on)\s+(?!(?:front|top|between|board)\b)", re.IGNORECASE),
        "when": re.compile(r"^(?:at|on|for)\s+", re.IGNORECASE),
        "how long": re.compile(r"^for\s+", re.IGNORECASE),
        "who": re.compile(r"^(?:to|for)\s+", re.IGNORECASE),
    }
)
"""Only those that add nothing to the kind: "from Madrid" and "in two hours" keep theirs."""


class GoalProblem(enum.Enum):
    UNREADABLE = "unreadable"
    NO_VERB = "no_verb"
    TOO_LONG = "too_long"
    JOINED = "joined"
    TOO_FEW_DETAILS = "too_few_details"
    PRACTICE_LANGUAGE = "practice_language"
    REPEAT = "repeat"


@dataclass(frozen=True)
class GoalFault:
    """Why a goal cannot be used, told to the model when it writes another."""

    problem: GoalProblem
    repeated: str | None = None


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
    if level in LEVELS_OF_ONE_SENTENCE and _joins_two_things(goal):
        return GoalProblem.JOINED
    if len(details) < MIN_DETAILS:
        return GoalProblem.TOO_FEW_DETAILS
    if _has_practice_language(goal, partner_line):
        return GoalProblem.PRACTICE_LANGUAGE
    return None if repeated_goal(goal, earlier_goals) is None else GoalProblem.REPEAT


def _joins_two_things(goal: str) -> bool:
    """A statement and a question need a sentence each."""
    return any(joined.search(goal) for joined in (_STATEMENT_AND_QUESTION, _QUESTION_AND_STATEMENT))


def repeated_goal(goal: str, earlier_goals: Iterable[str]) -> str | None:
    """The earlier goal that this one says again, if any."""
    return next((earlier for earlier in earlier_goals if _is_repeat(goal, earlier)), None)


def span_of(goal: str, words: str) -> tuple[int, int] | None:
    """Where the goal says these words, as whole words and whatever their capitals."""
    return next(iter(_spans_of(goal, words)), None)


def _spans_of(goal: str, words: str) -> list[tuple[int, int]]:
    whole_words = re.compile(rf"(?<!\w){re.escape(words)}(?!\w)", re.IGNORECASE)
    return [match.span() for match in whole_words.finditer(goal)]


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
    span = span_of(goal, detail.text)
    return None if span is None else _Found(_without_preposition(goal, detail), *span)


def _without_preposition(goal: str, detail: GoalDetail) -> GoalDetail:
    """ "where: to Madrid" becomes "where: Madrid", as in "You didn't say where: Madrid."

    Not in "from Madrid to Toledo and back to Madrid": only the whole detail tells which one.
    """
    preposition = _PREPOSITION_SAID_BY_KIND.get(detail.kind)
    if preposition is None:
        return detail
    short_text = preposition.sub("", detail.text, count=1)
    is_ambiguous = len(_spans_of(goal, short_text)) > 1
    return detail if is_ambiguous else GoalDetail(detail.kind, short_text)


def _telling_words(text: str) -> frozenset[str]:
    words = (word.casefold().replace("’", "'") for word in _WORD.findall(text))
    return frozenset(words) - _FILLER_WORDS


def _has_practice_language(goal: str, partner_line: str) -> bool:
    """Names are capitalised, so only lower-case words can give the practice language away."""
    has_foreign_word = any(map(_is_foreign, _WORD.findall(goal)))
    quotations = (*_QUOTED.findall(goal), *_SINGLE_QUOTED.findall(goal))
    has_quoted_word = any(quoted[0].islower() for quoted in quotations)
    return has_foreign_word or has_quoted_word or _copies_two_words(goal, partner_line)


def _is_foreign(word: str) -> bool:
    has_accent = not word.replace("’", "'").isascii()
    return has_accent and word[0].islower() and word not in _ENGLISH_WITH_ACCENTS


def _copies_two_words(goal: str, partner_line: str) -> bool:
    words = _WORD.findall(goal)
    line = [word.casefold() for word in _WORD.findall(partner_line)]
    pairs_of_line = set(zip(line, line[1:], strict=False))
    return any(
        pair in pairs_of_line and pair[0].islower() and pair[1].islower()
        for pair in zip(words, words[1:], strict=False)
    )


def _is_repeat(goal: str, earlier: str) -> bool:
    words = _telling_words(goal) - _MEASURING_WORDS
    earlier_words = _telling_words(earlier) - _MEASURING_WORDS
    if _questions_in(goal) != _questions_in(earlier) or _differ_in_colour(words, earlier_words):
        return False
    everything = words | earlier_words
    return bool(everything) and len(words & earlier_words) / len(everything) >= REPEAT_SHARE


def _questions_in(goal: str) -> frozenset[str]:
    return frozenset(name for name, words in _QUESTIONS.items() if words.search(goal))


def _differ_in_colour(words: frozenset[str], earlier_words: frozenset[str]) -> bool:
    colours, earlier_colours = words & _COLOURS, earlier_words & _COLOURS
    return bool(colours and earlier_colours) and colours != earlier_colours
