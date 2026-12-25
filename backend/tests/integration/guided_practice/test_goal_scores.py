"""012 T148: how the goal benchmark counts, on rows of our own."""

import pytest

from app.conversation_levels import ConversationLevel
from app.guided_practice.prompts import GoalRequest, goal_prompt
from app.practice_languages import ConversationLanguages
from tests.integration.guided_practice.goal_scores import (
    PROMPT_EXAMPLES,
    GoalRow,
    copied_examples,
    goal_totals,
    has_several_sentences,
    review_sheet,
)

FIELDS = {
    "group": 0,
    "language": "es",
    "level": "beginner",
    "scenario": "buy-train-ticket",
    "is_ending": False,
    "learner_line": None,
    "partner_line": "¿Adónde va?",
    "goal": "Say that you want to go to Seville at nine.",
    "details": ["where: Seville", "when: nine"],
    "rejected": [],
    "refusals": 0,
    "practice_words": [],
    "phrase": "Quiero ir a Sevilla a las nueve.",
    "english_words": [],
    "hint_words": ["Sevilla", "nueve"],
    "hints_rejected": [],
    "goal_seconds": 3.0,
    "hint_seconds": 2.0,
}


def _row(**changes) -> GoalRow:
    return GoalRow(**{**FIELDS, **changes})


def test_rejections_are_counted_by_rule():
    repeat = ["repeat", "Say it again at nine.", "Say it at nine."]
    rows = [
        _row(rejected=[repeat]),
        _row(rejected=[repeat, ["too_long", "Say …", None]], refusals=1),
        _row(hints_rejected=["too_few_words"]),
    ]

    totals = goal_totals(rows)

    assert totals.rejections == {"repeat": 2, "too_long": 1}
    assert (totals.goals, totals.at_first_try, totals.refusals) == (3, 1, 1)
    assert totals.hint_rejections == {"too_few_words": 1}


def test_foreign_words_are_counted_by_goal_and_by_phrase():
    rows = [_row(practice_words=["billete", "ida"]), _row(english_words=["the"]), _row()]

    totals = goal_totals(rows)

    assert (totals.goals_with_practice_words, totals.phrases_with_english) == (1, 1)


def test_only_beginner_phrases_count_for_the_length_of_an_attempt():
    rows = [
        _row(phrase="Quiero dos."),
        _row(phrase="A las nueve, por favor."),
        _row(phrase="Uno dos tres cuatro."),
        _row(phrase="Sí.", level="natural"),
    ]

    totals = goal_totals(rows)

    assert (totals.beginner_phrases, totals.median_beginner_words) == (3, 4)


def test_only_beginner_phrases_are_counted_for_having_several_sentences():
    several = "Quiero dos billetes. Salgo mañana."
    rows = [_row(phrase=several), _row(), _row(phrase=several, level="natural")]

    assert goal_totals(rows).beginner_phrases_of_several_sentences == 1


@pytest.mark.parametrize(
    "phrase",
    [
        "Sí. Quiero dos billetes para mañana.",
        "Sí, por favor. Quiero dos cafés.",
        "Quiero dos cafés, por favor. Gracias.",
        "¡Adiós! Vuelvo el viernes con dos amigos.",
        "Auf Wiedersehen! Ich komme am Freitag.",
        "Ich komme am 5. Mai mit zwei Freunden.",
        "Salgo a las 9 p. m. con dos amigos.",
        "Ich habe um acht einen Termin bei Dr. Weber.",
        "Tengo una reserva para el Sr. Smith y la Sra. López.",
        "Ho una prenotazione per il Sig. Rossi.",
        "Ich möchte morgen nach St. Pauli fahren.",
        "Quiero dos billetes a EE. UU. para mañana.",
        "Quiero dos billetes",
    ],
)
def test_a_courtesy_or_an_abbreviation_makes_no_second_sentence(phrase):
    assert not has_several_sentences(phrase)


@pytest.mark.parametrize(
    "phrase",
    [
        "Quiero dos billetes. Salgo mañana.",
        "Quiero ventana y mesa. ¿Hay dos asientos?",
        "Non lo so. È a sinistra della banca?",
        "¡Adiós! Quiero dos cafés. Vuelvo mañana.",
        "Ich habe ein Zimmer… Mein Name ist Miller.",
    ],
)
def test_two_full_sentences_are_noticed(phrase):
    assert has_several_sentences(phrase)


def test_without_beginner_phrases_there_is_no_median():
    assert goal_totals([_row(level="natural")]).median_beginner_words is None


def test_the_times_have_a_median_and_a_90th_percentile():
    totals = goal_totals([_row(goal_seconds=second) for second in range(1, 11)])

    assert (totals.median_goal_seconds, totals.p90_goal_seconds) == (5.5, 9)


@pytest.mark.parametrize(
    ("goal", "copied"),
    [
        ("Ask for two tickets for tomorrow morning.", ["two tickets", "tomorrow morning"]),
        ("Say goodbye, and that you will come back on Friday.", ["come back on friday"]),
        ("Say that you want three tickets for tonight.", []),
    ],
)
def test_words_copied_from_the_prompts_examples_are_found(goal, copied):
    assert copied_examples(goal) == copied


def test_every_example_looked_for_is_really_in_the_prompt():
    languages = ConversationLanguages.of("es", "en")
    request = GoalRequest(
        "Scene",
        "What happens.",
        "The partner.",
        languages,
        ConversationLevel.BEGINNER,
        "Hola",
        None,
        (),
    )
    prompt = goal_prompt(request).casefold()

    assert [example for example in PROMPT_EXAMPLES if example not in prompt] == []


def test_the_review_sheet_has_a_numbered_row_to_judge_for_each_goal():
    rows = [
        _row(),
        _row(is_ending=True, partner_line="¡Adiós | hasta luego!", learner_line="Gracias."),
    ]

    lines = review_sheet(rows).splitlines()
    table = [line for line in lines if line.startswith("| ")]

    assert len(table) == 3
    assert table[1].startswith("| 1 | es, beginner, buy-train-ticket |  | ¿Adónde va? | Say that")
    assert "scene ends" in table[2] and "¡Adiós \\| hasta luego!" in table[2]
    assert table[1].endswith("|  |  |  |")
