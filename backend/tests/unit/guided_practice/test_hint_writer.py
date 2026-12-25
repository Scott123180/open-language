"""012 T105: one call makes all three hints, and they always agree (research R12)."""

import json

import pytest

from app.conversation_levels import ConversationLevel
from app.guided_practice.prompts import HintRequest
from app.guided_practice.services.answers import UnusableAnswerError
from app.guided_practice.services.hint_rules import has_several_sentences
from app.guided_practice.services.hint_writer import HintWriter
from app.guided_practice.services.storage import HintWord
from app.practice_languages import PRACTICE_LANGUAGES, ConversationLanguages
from app.services.llm.base import LLMError
from tests.support.scripted_goal_llm import (
    ONE_WORD_HINTS,
    TICKET_HINTS,
    TICKET_PHRASE,
    ScriptedGoalLLM,
    hint_answer,
)

GOAL = "Say that you want two tickets to Seville for tomorrow morning."
HINTS_IN = {
    "es": TICKET_HINTS,
    "de": hint_answer(
        "Ich möchte zwei Fahrkarten für morgen früh.",
        ("zwei Fahrkarten", "two tickets"),
        ("morgen früh", "tomorrow morning"),
    ),
    "it": hint_answer(
        "Vorrei due biglietti per domani mattina.",
        ("due biglietti", "two tickets"),
        ("domani mattina", "tomorrow morning"),
    ),
}


def _request(**changes) -> HintRequest:
    fields = {
        "goal": GOAL,
        "partner_line": "Buenos días. ¿Qué desea?",
        "languages": ConversationLanguages.of("es", "en"),
        "level": ConversationLevel.BEGINNER,
    }
    return HintRequest(**{**fields, **changes})


def _write(*answers, **changes):
    llm = ScriptedGoalLLM(*answers)
    return HintWriter(llm).write(_request(**changes)), llm


def test_the_languages_of_this_test_are_all_that_the_app_offers():
    assert set(HINTS_IN) == set(PRACTICE_LANGUAGES)


@pytest.mark.parametrize("code", PRACTICE_LANGUAGES)
def test_one_call_makes_the_words_the_start_and_the_phrase(code):
    answer = json.loads(HINTS_IN[code])

    hints, llm = _write(HINTS_IN[code], languages=ConversationLanguages.of(code, "en"))

    assert hints.phrase == answer["phrase"]
    assert [pair.word for pair in hints.words] == [pair["word"] for pair in answer["words"]]
    assert hints.phrase.startswith(hints.start.removesuffix("…"))
    [prompt] = llm.prompts
    assert PRACTICE_LANGUAGES[code].name in prompt


def test_the_prompt_has_the_goal_and_the_partners_line():
    _hints, llm = _write(TICKET_HINTS)

    assert GOAL in llm.prompts[0]
    assert "Buenos días. ¿Qué desea?" in llm.prompts[0]


def test_a_goal_whose_line_is_gone_still_gets_hints():
    hints, llm = _write(TICKET_HINTS, partner_line=None)

    assert hints.phrase == TICKET_PHRASE
    assert "None" not in llm.prompts[0]


def test_the_phrase_follows_the_level():
    _hints, beginner = _write(TICKET_HINTS)
    _hints, natural = _write(TICKET_HINTS, level=ConversationLevel.NATURAL)

    assert "at most 8 words per sentence" in beginner.prompts[0]
    assert "words per sentence" not in natural.prompts[0]


@pytest.mark.parametrize(
    ("phrase", "start"),
    [
        (TICKET_PHRASE, "Quiero dos billetes…"),
        ("¿A qué hora sale el próximo tren a Sevilla mañana por la mañana?", "¿A qué hora…"),
        ("Quiero pagar con tarjeta, por favor, señor.", "Quiero pagar con…"),
        ("Hola, quiero pagar con tarjeta.", "Hola, quiero…"),
        ("Pago mañana.", "Pago…"),
    ],
)
def test_the_start_is_cut_from_the_phrase(phrase, start):
    words = [(word.strip(",.¿?"), "meaning") for word in phrase.split() if len(word) > 3][:2]

    hints, _llm = _write(hint_answer(phrase, *words))

    assert hints.start == start


def test_words_that_are_not_in_the_phrase_are_dropped():
    hints, llm = _write(
        hint_answer(
            TICKET_PHRASE,
            ("tarjeta", "card"),
            ("DOS BILLETES", "two tickets"),
            ("bille", "part of a word"),
            ("lletes", "part of a word"),
            ("Sevilla", "Seville"),
        )
    )

    assert hints.words == (HintWord("dos billetes", "two tickets"), HintWord("Sevilla", "Seville"))
    assert len(llm.prompts) == 1


@pytest.mark.parametrize(
    "useless",
    [
        ("a", "to"),
        ("la", "the"),
        ("dos billetes", "again"),
        ("mañana", " "),
        (TICKET_PHRASE, "all"),
    ],
)
def test_a_pair_that_helps_too_little_or_too_much_is_dropped(useless):
    hints, _llm = _write(
        hint_answer(TICKET_PHRASE, ("dos billetes", "two tickets"), ("Sevilla", "Seville"), useless)
    )

    assert [pair.word for pair in hints.words] == ["dos billetes", "Sevilla"]


@pytest.mark.parametrize(
    ("phrase", "pairs"),
    [
        ("Quiero té.", ("Quiero", "té")),
        ("Quiero ir a Sevilla.", ("ir", "Sevilla")),
        ("Ein Ei, bitte.", ("Ei", "bitte")),
        ("Un tè, per favore.", ("tè", "per favore")),
    ],
)
def test_a_short_word_stays_when_there_would_be_too_few_without_it(phrase, pairs):
    hints, llm = _write(hint_answer(phrase, ("a", "to"), *((word, "x") for word in pairs)))

    assert tuple(pair.word for pair in hints.words) == pairs
    assert len(llm.prompts) == 1


def test_only_as_many_short_words_stay_as_are_needed():
    phrase = "Quiero ir a la playa."

    hints, _llm = _write(hint_answer(phrase, ("playa", "beach"), ("ir", "go"), ("la", "the")))

    assert [pair.word for pair in hints.words] == ["playa", "ir"]


def test_a_single_letter_never_counts_as_a_key_word():
    with pytest.raises(UnusableAnswerError):
        _write(*[hint_answer("Voy a Sevilla.", ("a", "to"), ("Sevilla", "Seville"))] * 2)


def test_the_model_is_told_the_rule_for_short_words():
    _hints, llm = _write(ONE_WORD_HINTS, TICKET_HINTS)

    assert "at least 3 letters" in llm.prompts[0]


def test_there_are_at_most_three_pairs():
    pairs = [("Quiero", "I want"), ("dos", "two"), ("billetes", "tickets"), ("Sevilla", "Seville")]

    hints, _llm = _write(hint_answer(TICKET_PHRASE, *pairs))

    assert len(hints.words) == 3


@pytest.mark.parametrize(
    "unusable",
    [
        ONE_WORD_HINTS,
        "not json",
        "[]",
        json.dumps({"phrase": TICKET_PHRASE}),
        json.dumps({"phrase": 3, "words": []}),
        json.dumps({"phrase": TICKET_PHRASE, "words": ["dos billetes", "Sevilla"]}),
        json.dumps({"phrase": TICKET_PHRASE, "words": [{"word": "dos"}, {"word": 1}]}),
        hint_answer("Quiero.", ("Quiero", "I want"), ("Quiero", "I want")),
        hint_answer("", ("dos billetes", "two tickets"), ("Sevilla", "Seville")),
    ],
)
def test_unusable_hints_are_written_once_more(unusable):
    hints, llm = _write(unusable, TICKET_HINTS)

    assert hints.phrase == TICKET_PHRASE
    assert len(llm.prompts) == 2
    assert llm.prompts[1].startswith(llm.prompts[0])


def test_two_unusable_answers_are_a_failure():
    with pytest.raises(UnusableAnswerError):
        _write(ONE_WORD_HINTS, "not json", TICKET_HINTS)


# --- one sentence, at Beginner (FR-038) ----------------------------------------------------

TWO_SENTENCES = hint_answer(
    "Quiero dos billetes. Salgo mañana.", ("dos billetes", "two tickets"), ("mañana", "tomorrow")
)
ALSO_TWO_SENTENCES = hint_answer(
    "Quiero dos billetes. Es para mañana.", ("dos billetes", "two tickets"), ("mañana", "tomorrow")
)


def test_only_a_beginner_is_promised_one_sentence():
    _hints, beginner = _write(TICKET_HINTS)
    _hints, natural = _write(TICKET_HINTS, level=ConversationLevel.NATURAL)

    assert "one sentence" in beginner.prompts[0]
    assert "one sentence" not in natural.prompts[0]


def test_a_beginner_phrase_of_two_sentences_is_written_once_more():
    hints, llm = _write(TWO_SENTENCES, TICKET_HINTS)

    assert hints.phrase == TICKET_PHRASE
    assert "more than one sentence" in llm.prompts[1]


def test_a_second_phrase_of_two_sentences_is_used():
    hints, llm = _write(TWO_SENTENCES, ALSO_TWO_SENTENCES)

    assert hints.phrase == "Quiero dos billetes. Es para mañana."
    assert len(llm.prompts) == 2


@pytest.mark.parametrize(
    "failure", ["not json", ONE_WORD_HINTS, LLMError("down", "The model is not running.")]
)
def test_two_sentences_are_better_than_an_error(failure):
    hints, _llm = _write(TWO_SENTENCES, failure)

    assert hints.phrase == "Quiero dos billetes. Salgo mañana."


@pytest.mark.parametrize(
    "level", [each for each in ConversationLevel if each != ConversationLevel.BEGINNER]
)
def test_other_levels_may_use_two_sentences_at_once(level):
    hints, llm = _write(TWO_SENTENCES, level=level)

    assert hints.phrase == "Quiero dos billetes. Salgo mañana."
    assert len(llm.prompts) == 1


@pytest.mark.parametrize(
    "phrase",
    [
        "Sí, quiero dos billetes para mañana.",
        "Sí. Quiero dos billetes para mañana.",
        "¡Adiós! Vuelvo el viernes con dos amigos.",
        "Auf Wiedersehen! Ich komme am Freitag.",
        "Ich komme am 5. Mai mit zwei Freunden.",
        "Salgo a las 9 p. m. con dos amigos.",
        "Quiero dos billetes",
    ],
)
def test_a_short_opening_or_an_abbreviation_makes_no_second_sentence(phrase):
    assert not has_several_sentences(phrase)


@pytest.mark.parametrize(
    "phrase",
    [
        "Quiero ventana y mesa. ¿Hay dos asientos?",
        "Non lo so. È a sinistra della banca?",
        "¡Adiós! Quiero dos cafés. Vuelvo mañana.",
        "Ich habe ein Zimmer… Mein Name ist Miller.",
    ],
)
def test_two_full_sentences_are_noticed(phrase):
    assert has_several_sentences(phrase)


def test_a_provider_error_is_raised_at_once():
    with pytest.raises(LLMError, match="down"):
        _write(LLMError("down", "Ollama is not running."), TICKET_HINTS)
