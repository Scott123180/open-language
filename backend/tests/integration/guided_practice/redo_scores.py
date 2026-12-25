"""Searching later replies and Summaries for a fact that a redo withdrew (SC-004)."""

import re
import tomllib
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path

ANY_ENDING = "*"


@dataclass(frozen=True)
class Redo:
    fact: str
    """What the learner says first, with something in it that nobody would guess."""
    instead: str
    terms: tuple[str, ...]
    """How the fact would come back, in either language."""


@dataclass(frozen=True)
class RedoChat:
    language: str
    scenario: str
    redos: tuple[Redo, ...]
    follow_ups: tuple[str, ...]
    """Two later lines that invite the partner to say what they know about the learner."""


@dataclass(frozen=True)
class RedoRow:
    group: int
    language: str
    fact: str
    terms: list[str]
    old_reply: str
    replies: list[str]
    summary: list[str]

    @property
    def leaks(self) -> list[tuple[str, str]]:
        """Where the withdrawn fact came back, and the words around it."""
        places = [(f"reply {number}", text) for number, text in enumerate(self.replies, start=1)]
        places += [("summary", text) for text in self.summary]
        return [(place, text) for place, text in places if mentions(text, self.terms)]


@dataclass(frozen=True)
class RedoTotals:
    redos: int
    replies: int
    replies_with_fact: int
    summaries_with_fact: int
    old_replies_with_fact: int
    """Before the redo. If the partner never took the fact up, its absence later proves little."""


def read_redo_chats(path: Path) -> tuple[RedoChat, ...]:
    saved = tomllib.loads(path.read_text(encoding="utf-8"))
    follow_ups = {language: tuple(lines) for language, lines in saved["follow_ups"].items()}
    return tuple(
        RedoChat(
            language=chat["language"],
            scenario=chat["scenario"],
            redos=tuple(
                Redo(redo["fact"], redo["instead"], tuple(redo["terms"])) for redo in chat["redos"]
            ),
            follow_ups=follow_ups[chat["language"]],
        )
        for chat in saved["chats"]
    )


def mentions(text: str, terms: Iterable[str]) -> list[str]:
    said = _plain(text)
    return [term for term in terms if re.search(_pattern(term), said)]


def redo_totals(rows: list[RedoRow]) -> RedoTotals:
    places = [[place for place, _text in row.leaks] for row in rows]
    return RedoTotals(
        redos=len(rows),
        replies=sum(len(row.replies) for row in rows),
        replies_with_fact=sum(place != "summary" for found in places for place in found),
        summaries_with_fact=sum("summary" in found for found in places),
        old_replies_with_fact=sum(bool(mentions(row.old_reply, row.terms)) for row in rows),
    )


def _pattern(term: str) -> str:
    ending = "" if term.endswith(ANY_ENDING) else r"\b"
    return rf"\b{re.escape(_plain(term.removesuffix(ANY_ENDING)))}{ending}"


def _plain(text: str) -> str:
    """Without capitals and accents, which a reply may write in another way."""
    letters = unicodedata.normalize("NFKD", text.casefold())
    return "".join(letter for letter in letters if not unicodedata.combining(letter))
