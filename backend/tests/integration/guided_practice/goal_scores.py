"""Counting what the goal benchmark saw, and the sheet that a person judges it on (SC-007)."""

import re
import statistics
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass

from app.conversation_levels import ConversationLevel
from tests.integration.guided_practice.benchmark_results import percentile_90

PROMPT_EXAMPLES = (
    "two tickets",
    "tomorrow morning",
    "an umbrella",
    "a street map",
    "come back on friday",
)
"""What the prompt says as an example. A model may copy it where it does not belong."""

SHORT_OPENING_MAX_WORDS = 2
_ABBREVIATION = re.compile(
    r"\b(Dr|Dra|Dott|Prof|Sr|Sra|Srta|Sig|Hr|Fr|St|Str|Nr|EE|UU|Ud|Uds|Av|Avda)\.", re.IGNORECASE
)
_SENTENCE_END = re.compile(r"(?<!\d)(?<!\b\w)[.!?…]+[\"”»]?\s+")
"""Not after a number or a single letter: "am 5. Mai", "9 p. m."."""
_COURTESY = re.compile(
    r"\W*(?:(?:sí|sì|ja|no|nein|por|favor|gracias|muchas|adiós|hasta|luego|pronto|bitte|danke|vielen"
    r"|dank|schön|tschüss|auf|wiedersehen|grazie|mille|prego|per|favore|piacere|arrivederci|ciao)"
    r"\b\W*)+",
    re.IGNORECASE,
)

_SHEET_HEAD = """# Goals to review (SC-007)

At least 90% must fit the partner's last line. None may be met by a bare yes, no or single word,
and none may hold words of the practice language, except names.

| # | Chat | Learner said | Partner's last line | Goal | One way to say it | Fits? | One word enough? | Foreign word? |
|---|---|---|---|---|---|---|---|---|
"""


@dataclass(frozen=True)
class GoalRow:
    group: int
    language: str
    level: str
    scenario: str
    is_ending: bool
    learner_line: str | None
    partner_line: str
    goal: str
    details: list[str]
    rejected: list[list[str | None]]
    """(rule, the goal it refused, the earlier goal it was said to repeat), in order."""
    refusals: int
    """How often both tries were refused, so that the learner had to press Retry."""
    practice_words: list[str]
    phrase: str
    english_words: list[str]
    hint_words: list[str]
    hints_rejected: list[str]
    goal_seconds: float
    hint_seconds: float


@dataclass(frozen=True)
class GoalTotals:
    goals: int
    at_first_try: int
    refusals: int
    rejections: dict[str, int]
    hint_rejections: dict[str, int]
    goals_with_practice_words: int
    phrases_with_english: int
    goals_with_copied_examples: int
    beginner_phrases: int
    beginner_phrases_of_several_sentences: int
    median_beginner_words: float | None
    median_goal_seconds: float
    p90_goal_seconds: float
    median_hint_seconds: float


def goal_totals(rows: list[GoalRow]) -> GoalTotals:
    beginner = [row.phrase for row in rows if _is_beginner(row)]
    goal_seconds = [row.goal_seconds for row in rows]
    return GoalTotals(
        goals=len(rows),
        at_first_try=sum(not row.rejected for row in rows),
        refusals=sum(row.refusals for row in rows),
        rejections=dict(Counter(rejected[0] for row in rows for rejected in row.rejected)),
        hint_rejections=dict(Counter(rule for row in rows for rule in row.hints_rejected)),
        goals_with_practice_words=sum(bool(row.practice_words) for row in rows),
        phrases_with_english=sum(bool(row.english_words) for row in rows),
        goals_with_copied_examples=sum(bool(copied_examples(row.goal)) for row in rows),
        beginner_phrases=len(beginner),
        beginner_phrases_of_several_sentences=sum(map(has_several_sentences, beginner)),
        median_beginner_words=_median_words(beginner),
        median_goal_seconds=statistics.median(goal_seconds),
        p90_goal_seconds=percentile_90(goal_seconds),
        median_hint_seconds=statistics.median(row.hint_seconds for row in rows),
    )


def _median_words(phrases: list[str]) -> float | None:
    return statistics.median(map(_word_count, phrases)) if phrases else None


def copied_examples(goal: str) -> list[str]:
    said = goal.casefold()
    return [example for example in PROMPT_EXAMPLES if example in said]


def has_several_sentences(phrase: str) -> bool:
    """A short opening, a "please" and a "thank you" are no sentences of their own."""
    opening, *others = _SENTENCE_END.split(_ABBREVIATION.sub(r"\1", phrase.strip()))
    is_short = _word_count(opening) <= SHORT_OPENING_MAX_WORDS or _is_courtesy(opening)
    full_sentences = [sentence for sentence in others if not _is_courtesy(sentence)]
    return len(full_sentences) > (1 if is_short else 0)


def _is_courtesy(sentence: str) -> bool:
    return _COURTESY.fullmatch(sentence) is not None


def review_sheet(rows: Iterable[GoalRow]) -> str:
    return _SHEET_HEAD + "".join(
        f"{_sheet_row(number, row)}\n" for number, row in enumerate(rows, start=1)
    )


def _sheet_row(number: int, row: GoalRow) -> str:
    chat = f"{row.language}, {row.level}, {row.scenario}{', scene ends' if row.is_ending else ''}"
    cells = (str(number), chat, row.learner_line or "", row.partner_line, row.goal, row.phrase)
    escaped = (" ".join(cell.split()).replace("|", "\\|") for cell in cells)
    return f"| {' | '.join(escaped)} |  |  |  |"


def _is_beginner(row: GoalRow) -> bool:
    return row.level == ConversationLevel.BEGINNER.value


def _word_count(phrase: str) -> int:
    return sum(any(map(str.isalnum, word)) for word in phrase.split())
