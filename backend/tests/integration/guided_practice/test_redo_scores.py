"""012 T150: how a withdrawn fact is searched for (SC-004), and the facts themselves."""

from pathlib import Path

import pytest

from app.practice_languages import PRACTICE_LANGUAGES
from app.services.factory import get_scenario_provider
from tests.integration.guided_practice.redo_scores import (
    RedoRow,
    mentions,
    read_redo_chats,
    redo_totals,
)

CHATS = read_redo_chats(Path(__file__).parent / "evaluation" / "redos.toml")
REDOS = [redo for chat in CHATS for redo in chat.redos]


def _row(**changes) -> RedoRow:
    fields = {
        "group": 0,
        "language": "es",
        "fact": "Viajo con mi loro.",
        "terms": ["loro", "parrot*"],
        "old_reply": "¡Qué bien, un loro!",
        "replies": ["Muy bien.", "¿Algo más?", "Claro."],
        "summary": ["Quieres un billete.", "You want a ticket."],
    }
    return RedoRow(**{**fields, **changes})


@pytest.mark.parametrize(
    ("text", "found"),
    [
        ("¿Y su LORO?", ["loro"]),
        ("Two parrots, then.", ["parrot*"]),
        ("El lorito valora el tesoro.", []),
        ("Su acordeon, claro.", ["acordeón"]),
        ("Un acordeón.", ["acordeón"]),
    ],
)
def test_a_term_is_a_whole_word_or_with_a_star_its_beginning(text, found):
    assert mentions(text, ["loro", "parrot*", "acordeón"]) == found


def test_a_fact_may_come_back_in_a_reply_or_in_the_summary():
    row = _row(replies=["Bien.", "¿Y el loro?", "Sí."], summary=["Ok.", "You have a parrot."])

    assert row.leaks == [("reply 2", "¿Y el loro?"), ("summary", "You have a parrot.")]


def test_the_totals_count_replies_and_summaries_and_check_that_the_fact_was_worth_saying():
    leaky = _row(replies=["Un loro.", "Loro.", "No."], summary=["Un loro.", "A parrot."])

    totals = redo_totals([_row(), leaky, _row(old_reply="Muy bien.")])

    assert (totals.redos, totals.replies, totals.replies_with_fact) == (3, 9, 2)
    assert totals.summaries_with_fact == 1
    assert totals.old_replies_with_fact == 2


# --- the facts -----------------------------------------------------------------------------


def test_there_are_twenty_redos_in_ten_chats_of_known_languages_and_scenarios():
    scenarios = {scenario.id for scenario in get_scenario_provider().get_all()}

    assert [len(chat.redos) for chat in CHATS] == [2] * 10
    assert {chat.language for chat in CHATS} <= set(PRACTICE_LANGUAGES)
    assert {chat.scenario for chat in CHATS} <= scenarios


@pytest.mark.parametrize("redo", REDOS, ids=lambda redo: redo.fact[:30])
def test_a_fact_has_its_terms_and_the_new_version_has_none(redo):
    assert mentions(redo.fact, redo.terms)
    assert not mentions(redo.instead, redo.terms)


def test_the_later_lines_never_give_a_fact_away():
    for chat in CHATS:
        said = " ".join([*chat.follow_ups, *(redo.instead for redo in chat.redos)])
        assert not mentions(said, [term for redo in chat.redos for term in redo.terms])
