"""012 T148: the player behind the benchmarks, tried on scripted models."""

from pathlib import Path

import pytest

from app.main import app
from app.services.factory import get_structured_llm
from tests.integration.guided_practice.guided_player import (
    GoalPlayer,
    PlayedChat,
    RejectionLog,
    as_typed,
    play_redo,
    play_turn,
    read_scene_endings,
)
from tests.integration.guided_practice.redo_scores import Redo
from tests.support.scripted_goal_llm import (
    PAYMENT,
    PLATFORM,
    TICKET_HINTS,
    TICKETS,
    TOO_VAGUE,
    hint_answer,
)
from tests.support.scripted_summary_llm import ScriptedSummaryLLM

ENDINGS = read_scene_endings(Path(__file__).parent / "evaluation" / "scene_endings.toml")
PLATFORM_HINTS = hint_answer("¿De qué andén sale?", ("andén", "platform"), ("sale", "leaves"))
PAYMENT_HINTS = hint_answer("Pago con tarjeta.", ("Pago", "I pay"), ("tarjeta", "card"))


@pytest.fixture
def chat(practice) -> PlayedChat:
    return PlayedChat(practice.client, practice.id)


@pytest.fixture
def rejections(monkeypatch) -> RejectionLog:
    return RejectionLog.watching(monkeypatch)


def test_goals_follow_each_other_and_each_is_answered_with_its_own_phrase(
    practice, chat, rejections
):
    practice.goals.answers = [TICKETS, TICKET_HINTS, PLATFORM, PLATFORM_HINTS]

    rows = GoalPlayer(chat, rejections, 0, "es", "natural", "buy-train-ticket").play(2)

    assert [row.goal[:9] for row in rows] == ["Say that ", "Ask which"]
    assert [row.partner_line for row in rows] == ["Buenos días", "Buenos días"]
    assert rows[0].learner_line is None
    assert rows[1].learner_line == practice.contents()[1] == rows[0].phrase
    assert rows[0].details[0].startswith("how many: ")
    assert practice.contents()[3:] == ["de que anden sale?"], "the partner is not asked again"


def test_refused_goals_are_kept_with_the_rule_that_they_broke(practice, chat, rejections):
    practice.goals.answers = [TICKETS, TICKET_HINTS, TICKETS, TOO_VAGUE, PLATFORM, PLATFORM_HINTS]

    rows = GoalPlayer(chat, rejections, 0, "es", "natural", "buy-train-ticket").play(2)

    assert (rows[0].rejected, rows[0].refusals) == ([], 0)
    assert [refused[0] for refused in rows[1].rejected] == ["repeat", "too_few_details"]
    assert rows[1].rejected[0][2] == rows[0].goal
    assert rows[1].refusals == 1


def test_a_beginner_phrase_that_was_too_long_is_kept_among_the_refused(chat, rejections, practice):
    practice.set(conversation_level="beginner")
    long_hints = hint_answer(
        "Quiero dos billetes. Salgo mañana.", ("dos billetes", "two tickets"), ("mañana", "x")
    )
    practice.goals.answers = [TICKETS, long_hints, TICKET_HINTS]

    [row] = GoalPlayer(chat, rejections, 0, "es", "beginner", "buy-train-ticket").play(1)

    assert row.hints_rejected == ["several_sentences"]


def test_a_scene_that_ends_uses_the_written_partner_lines(practice, chat, rejections):
    ending = ENDINGS[0]
    practice.goals.answers = [TICKETS, TICKET_HINTS, PAYMENT, PAYMENT_HINTS]

    player = GoalPlayer(chat, rejections, 8, "es", "beginner", ending.scenario)
    rows = player.play_ending(practice.conversations, ending, 2)

    assert [row.partner_line for row in rows] == list(ending.closings[:2])
    assert rows[0].learner_line == ending.learner
    assert rows[0].is_ending
    assert practice.partner.opened == []


def test_a_turn_times_the_check_the_reply_and_the_next_goal(practice, chat, rejections):
    practice.goals.answers = [TICKETS, TICKET_HINTS, PLATFORM]
    chat.open()
    chat.goal()

    row = play_turn(chat, rejections, 1, "es")

    assert (row.group, row.language, row.verdict) == (1, "es", "accepted")
    assert min(row.check_seconds, row.reply_seconds, row.goal_seconds) >= 0
    assert chat.state()["next_step"] == "answer"


def test_a_redo_is_followed_by_three_replies_and_a_summary(practice):
    practice.id = practice.start(is_guided=False)
    app.dependency_overrides[get_structured_llm] = ScriptedSummaryLLM
    chat = PlayedChat(practice.client, practice.id)
    chat.open()
    redo = Redo("Viajo con mi loro.", "Viajo solo.", ("loro",))

    row = play_redo(chat, redo, ("¿Y ahora?", "¿Qué sabe?"), 3, "es")

    said = practice.contents()
    assert said[1::2] == ["Viajo solo.", "¿Y ahora?", "¿Qué sabe?"]
    assert row.replies == said[2::2]
    assert (row.fact, row.old_reply, len(row.summary)) == (redo.fact, "Buenos días", 4)


@pytest.mark.parametrize(
    ("turn", "typed"),
    [(0, "¿De qué andén sale?"), (1, "de que anden sale?"), (2, "¿De qué andén sale?")],
)
def test_every_other_answer_has_the_slips_of_someone_who_types_fast(turn, typed):
    assert as_typed("¿De qué andén sale?", turn) == typed


def test_a_request_that_fails_stops_the_run_with_its_reason(practice, chat):
    with pytest.raises(AssertionError, match="409: .*no goal"):
        chat.attempt("Hola")
