"""What code makes of the model's hints before the learner sees them (012 research R12). Pure."""

import enum
import re
from collections.abc import Iterable

from app.guided_practice.services.storage import HintWord

MIN_PAIRS, MAX_PAIRS = 2, 3
START_MAX_WORDS = 3
MIN_PHRASE_WORDS = 2
"""The start of a single word would give all of it away."""
USEFUL_WORD_LETTERS = 3
"""Shorter words are mostly like "la", but some are the key word itself, as "té" or "Ei"."""
MIN_WORD_LETTERS = 2
SHORT_OPENING_MAX_WORDS = 2
"""An opening such as "Sí." or "Auf Wiedersehen!" is no sentence of its own."""

ELLIPSIS = "…"
_CLOSING_MARKS = " .,;:!?"
_EDGES = _CLOSING_MARKS + '¡¿"“”„«»'


_SENTENCE_END = re.compile(r"(?<!\d)(?<!\b\w)[.!?…]+[\"”»]?\s+")
"""Not after a number or a single letter: "am 5. Mai", "9 p. m."."""


class HintProblem(enum.Enum):
    UNREADABLE = "unreadable"
    TOO_SHORT = "too_short"
    TOO_FEW_WORDS = "too_few_words"
    SEVERAL_SENTENCES = "several_sentences"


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
    return _without_spare_short_words(tuple(kept.values()))[:MAX_PAIRS]


def problem_with_hints(phrase: str, words: tuple[HintWord, ...]) -> HintProblem | None:
    if len(phrase.split()) < MIN_PHRASE_WORDS:
        return HintProblem.TOO_SHORT
    return HintProblem.TOO_FEW_WORDS if len(words) < MIN_PAIRS else None


def has_several_sentences(phrase: str) -> bool:
    opening, *others = _SENTENCE_END.split(phrase.strip())
    if len(opening.split()) <= SHORT_OPENING_MAX_WORDS:
        return len(others) > 1
    return bool(others)


def _without_spare_short_words(pairs: tuple[HintWord, ...]) -> tuple[HintWord, ...]:
    """Short words stay only to make up the least number of pairs."""
    useful = [pair for pair in pairs if _letters(pair.word) >= USEFUL_WORD_LETTERS]
    short = [pair for pair in pairs if pair not in useful]
    chosen = [*useful, *short[: max(0, MIN_PAIRS - len(useful))]]
    return tuple(pair for pair in pairs if pair in chosen)


def _letters(word: str) -> int:
    return sum(map(str.isalnum, word))


def _in_phrase(phrase: str, word: str) -> str | None:
    is_whole_phrase = word.casefold() == phrase.strip(_EDGES).casefold()
    if is_whole_phrase or _letters(word) < MIN_WORD_LETTERS:
        return None
    match = re.search(rf"(?<!\w){re.escape(word)}(?!\w)", phrase, re.IGNORECASE)
    return None if match is None else match.group()
