"""What code makes of the model's hints before the learner sees them (012 research R12). Pure."""

import enum
import re
from collections.abc import Iterable

from app.guided_practice.services.storage import HintWord

MIN_PAIRS, MAX_PAIRS = 2, 3
START_MAX_WORDS = 3
MIN_PHRASE_WORDS = 2
"""The start of a single word would give all of it away."""
MIN_WORD_LETTERS = 3
"""Drops "a" and "la", which help nobody to say the goal."""

ELLIPSIS = "…"
_CLOSING_MARKS = " .,;:!?"
_EDGES = _CLOSING_MARKS + '¡¿"“”„«»'


class HintProblem(enum.Enum):
    UNREADABLE = "unreadable"
    TOO_SHORT = "too_short"
    TOO_FEW_WORDS = "too_few_words"


def start_of(phrase: str) -> str:
    """The first words of the phrase, and never more than half of it."""
    words = phrase.split()
    shown = words[: min(START_MAX_WORDS, len(words) // 2)]
    return " ".join(shown).rstrip(_CLOSING_MARKS) + ELLIPSIS


def kept_pairs(phrase: str, pairs: Iterable[tuple[str, str]]) -> tuple[HintWord, ...]:
    """The pairs that the phrase really uses and that help, each once, as the phrase spells them."""
    kept: dict[str, HintWord] = {}
    for word, meaning in pairs:
        found = _in_phrase(phrase, word.strip(_EDGES))
        if found is not None and meaning.strip():
            kept.setdefault(found.casefold(), HintWord(found, meaning.strip()))
    return tuple(kept.values())[:MAX_PAIRS]


def problem_with_hints(phrase: str, words: tuple[HintWord, ...]) -> HintProblem | None:
    if len(phrase.split()) < MIN_PHRASE_WORDS:
        return HintProblem.TOO_SHORT
    return HintProblem.TOO_FEW_WORDS if len(words) < MIN_PAIRS else None


def _in_phrase(phrase: str, word: str) -> str | None:
    is_whole_phrase = word.casefold() == phrase.strip(_EDGES).casefold()
    if is_whole_phrase or sum(map(str.isalnum, word)) < MIN_WORD_LETTERS:
        return None
    match = re.search(rf"(?<!\w){re.escape(word)}(?!\w)", phrase, re.IGNORECASE)
    return None if match is None else match.group()
