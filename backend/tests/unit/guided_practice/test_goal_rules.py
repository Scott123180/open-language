"""012 T080: what code checks in a goal before the learner sees it (research R11)."""

import pytest

from app.conversation_levels import ConversationLevel
from app.guided_practice.services.goal_rules import (
    GoalProblem,
    kept_details,
    problem_with,
    repeated_goal,
    span_of,
)
from app.guided_practice.services.storage import GoalDetail

BEGINNER, NATURAL = ConversationLevel.BEGINNER, ConversationLevel.NATURAL
PARTNER_LINE = "Buenos días. ¿Quiere un billete sencillo o de ida y vuelta a Sevilla?"
GOAL = "Say that you want two tickets to Seville for tomorrow morning."
DETAILS = ("how many: two tickets", "when: tomorrow morning")


def _problem(goal=GOAL, details=DETAILS, level=BEGINNER, line=PARTNER_LINE, earlier=()):
    return problem_with(goal, kept_details(goal, details), level, line, earlier)


def test_a_specific_goal_has_no_problem():
    assert _problem() is None


# --- 1: a verb form and a length -----------------------------------------------------------


@pytest.mark.parametrize("goal", ["", "Two tickets for tomorrow morning.", "You want two tickets."])
def test_a_goal_starts_with_what_to_do(goal):
    assert _problem(goal) == GoalProblem.NO_VERB


def _goal_of(words: int) -> str:
    start = "Say that you want two tickets for tomorrow morning"
    return " ".join([*start.split(), *["please"] * (words - len(start.split()))]) + "."


def test_a_beginner_goal_has_at_most_18_words():
    assert _problem(_goal_of(18)) is None
    assert _problem(_goal_of(19)) == GoalProblem.TOO_LONG


def test_other_levels_may_have_a_longer_goal():
    assert _problem(_goal_of(19), level=NATURAL) is None


# --- one thing to say, at Beginner (FR-038) ------------------------------------------------

JOINED_GOALS = [
    "Say that you want the key and ask for room twelve's floor.",
    "Say that you have two heavy bags and ask where the elevator is.",
    "Say that you walk, and ask for a café near the station.",
    "Say that you don't know, and ask if it is left of the bank.",
    "Tell the agent that you are late, then ask which platform it is.",
    "Say yes, that you see the bank, and ask how far the station is.",
    "Ask where the museum is, and say that you walk.",
    "Ask for two coffees, and then tell the waiter that you are late.",
    "Say you are late, and ask where the platform is.",
    "Tell the agent you're late, and ask where the platform is.",
    "Say your name, and ask for a table for two.",
    "Tell the doctor your name, and ask when he comes.",
    "Give your name to your teacher, and ask when the class is.",
    "Spell your name, and ask for a table for two.",
    "Say that you have two bags. Ask where the platform is.",
    "Ask where the platform is. Say that you have two bags.",
    "Say that you have two bags, and please ask where the platform is.",
    "Say that you have a bag, and ask about the price.",
]
ONE_THING_TO_SAY = [
    "Say yes, and that you want a coffee and a sandwich.",
    "Say goodbye, and that you will come back Friday with two friends.",
    "Say no, and ask for a room with a shower.",
    "Say thank you, and ask where the bank is.",
    "Say good morning, and ask for a table for two.",
    "Say good evening. Ask for a table for two.",
    "Greet the waiter, and ask for a table for two.",
    "Say hello to the waiter, and ask for a table for two.",
    "Thank the clerk, and ask where the bank is.",
    "Thank your waiter, and ask for the bill.",
    "Say hello to your waiter, and ask for a table for two.",
    "Greet your neighbour, and ask where the bank is.",
    "Say goodbye to your teacher, and ask when the next class is.",
    "Say thanks for your meal, and ask for the bill.",
    "Agree with your friend, and ask for the bill.",
    "Say hi, and ask where the bank is.",
    "Say sorry, and ask where the bank is.",
    "Say excuse me, and ask where the bank is.",
    "Say yes, please, and ask for a window seat.",
    "Say no, thank you, and ask for the bill.",
    "Apologize, and ask for a new glass.",
    "Agree, and ask for a receipt.",
    "Say that you want to come in and ask about the job.",
    "Ask for a coffee and a sandwich.",
    "Ask the waiter to come and tell you the price of the soup.",
    "Ask the doctor to look at your arm and say what is wrong.",
]


def _problem_of_build(goal: str, level=BEGINNER) -> GoalProblem | None:
    """Any two details will do: these tests are about how the goal is built."""
    details = (GoalDetail(None, "one"), GoalDetail(None, "another"))
    return problem_with(goal, details, level, PARTNER_LINE, ())


@pytest.mark.parametrize("goal", JOINED_GOALS)
def test_a_beginner_goal_does_not_join_a_statement_and_a_question(goal):
    assert _problem_of_build(goal) == GoalProblem.JOINED


@pytest.mark.parametrize("goal", ONE_THING_TO_SAY)
def test_a_beginner_goal_may_open_with_a_short_answer_or_name_two_things(goal):
    assert _problem_of_build(goal) is None


@pytest.mark.parametrize("goal", JOINED_GOALS)
@pytest.mark.parametrize("level", [each for each in ConversationLevel if each != BEGINNER])
def test_other_levels_may_join_a_statement_and_a_question(goal, level):
    assert _problem_of_build(goal, level) is None


# --- 2: at least two details ---------------------------------------------------------------


@pytest.mark.parametrize(
    ("goal", "details"),
    [
        ("Say that you want water.", ("what: water",)),
        ("Say that you want water.", ("what: water", "who: you")),
        ("Say that you want water.", ("what: water", "when: tomorrow")),
        ("Ask for a small beer.", ("what: a small beer", "what: beer")),
        ("Say yes.", ("what: yes", "how: Say yes")),
        ("Say no, and that you want water.", ("what: no", "what: water")),
        ("Say that you need water.", ("what: need", "what: water")),
        ("Say that you have a reservation.", ("what: have", "what: a reservation")),
        ("Say that you'd like water.", ("what: you'd like", "what: water")),
        ("Say that you’d like water.", ("what: you’d like", "what: water")),
        ("Ask where the station is.", ("where: where", "what: the station")),
        (GOAL, ()),
    ],
)
def test_one_detail_means_that_one_word_might_do(goal, details):
    assert _problem(goal, details) == GoalProblem.TOO_FEW_DETAILS


def test_details_keep_their_kind_and_the_order_of_the_goal():
    details = kept_details(GOAL, ("When: Tomorrow Morning.", "how many: two tickets"))

    assert details == (
        GoalDetail("how many", "two tickets"),
        GoalDetail("when", "Tomorrow Morning"),
    )


@pytest.mark.parametrize("raw", ["seat: by the window", "by the window"])
def test_an_unknown_kind_is_dropped_and_its_text_kept(raw):
    details = kept_details("Ask for a table by the window.", ("what: a table", raw))

    assert details[1] == GoalDetail(None, "by the window")


def test_a_time_is_not_taken_for_a_kind():
    details = kept_details("Ask for a table at 8:30.", ("what: a table", "at 8:30"))

    assert details == (GoalDetail("what", "a table"), GoalDetail(None, "at 8:30"))


def test_of_two_equal_details_the_one_with_a_kind_stays():
    details = kept_details("Ask for a table at 8:30.", ("at 8:30", "when: at 8:30"))

    assert details == (GoalDetail("when", "8:30"),)


@pytest.mark.parametrize(
    ("raw", "kept"),
    [
        ("where: to Madrid", "Madrid"),
        ("where: in the city centre", "the city centre"),
        ("when: on Friday", "Friday"),
        ("when: at 8:30", "8:30"),
        ("how long: for three nights", "three nights"),
        ("who: for my brother", "my brother"),
        ("where: Madrid", "Madrid"),
    ],
)
def test_a_detail_loses_the_preposition_that_its_kind_already_says(raw, kept):
    goal = "Say to go to Madrid, in the city centre, on Friday at 8:30, for three nights, "
    goal += "for my brother."

    [detail] = kept_details(goal, (raw,))

    assert detail.text == kept


@pytest.mark.parametrize(
    "raw",
    [
        "how: by card",
        "how: on foot",
        "where: from Madrid",
        "where: near the window",
        "where: in front of the station",
        "where: on top of the shelf",
        "when: in two hours",
        "how many: at least two tickets",
        "at home",
    ],
)
def test_a_preposition_that_changes_the_meaning_stays(raw):
    text = raw.partition(": ")[2] or raw

    [detail] = kept_details(f"Say something {text}.", (raw,))

    assert detail.text == text


def test_a_detail_without_its_preposition_is_found_where_the_goal_had_it():
    goal = "Say that Madrid is lovely, and that you go to Madrid tomorrow."

    details = kept_details(goal, ("where: to Madrid", "when: tomorrow", "what: Madrid is lovely"))

    assert [detail.text for detail in details] == ["Madrid is lovely", "to Madrid", "tomorrow"]


def test_a_place_that_the_goal_names_twice_keeps_its_preposition():
    """Without it, the detail would be found again at the other place."""
    goal = "Say that you want one ticket from Madrid to Toledo and one ticket back to Madrid."

    details = kept_details(goal, ("where: to Toledo", "where: to Madrid"))

    assert [detail.text for detail in details] == ["Toledo", "to Madrid"]
    start, end = span_of(goal, details[1].text)
    assert goal[start - 5 : end] == "back to Madrid"


def test_a_detail_is_whole_words_of_the_goal():
    assert kept_details("Say that you want water.", ("what: wate", "what: ant")) == ()


def test_the_longer_of_two_overlapping_details_stays():
    goal = "Ask for a small beer and the menu."

    details = kept_details(goal, ("what: beer", "what: a small beer", "what: the menu"))

    assert [detail.text for detail in details] == ["a small beer", "the menu"]


def test_a_goal_has_at_most_three_details():
    goal = "Say that you want two tickets to Seville for tomorrow with a window seat."
    details = ("two tickets", "Seville", "tomorrow", "a window seat")

    assert len(kept_details(goal, details)) == 3


# --- 3: no practice language ---------------------------------------------------------------


@pytest.mark.parametrize(
    "goal",
    [
        "Say that you want two tickets for mañana, tomorrow morning.",
        "Say that you want two tickets, billete sencillo, for tomorrow morning.",
        'Ask what "billete" costs for two tickets tomorrow morning.',
        "Ask for two tickets “de vuelta” for tomorrow morning.",
        "Ask for «vuelta» with two tickets tomorrow morning.",
        "Ask what 'vuelta' means on your two tickets for tomorrow morning.",
        "Ask for two tickets, ‘ida y vuelta’, for tomorrow morning.",
        "Ask for two tickets, 'l'andata', for tomorrow morning.",
    ],
)
def test_a_goal_holds_no_practice_language(goal):
    assert _problem(goal) == GoalProblem.PRACTICE_LANGUAGE


@pytest.mark.parametrize(
    "goal",
    [
        "Say that you want two tickets to Málaga for tomorrow morning.",
        "Say that Íñigo García wants two tickets tomorrow morning.",
        'Ask for two tickets to "La Alhambra" for tomorrow morning.',
        "Say that you don't want two tickets for tomorrow morning, it's too early.",
        "Say that you'd like two tickets for tomorrow morning at 8 o'clock.",
        "Say that your friends' two tickets are for tomorrow morning, at eight o'clock.",
        "Ask for two tickets to 'La Alhambra' for tomorrow morning.",
    ],
)
def test_names_and_apostrophes_are_allowed(goal):
    assert _problem(goal) is None


@pytest.mark.parametrize(
    "word", ["café", "Jalapeños", "jalapeño", "fiancé", "fiancée", "entrée", "rosé", "crème brûlée"]
)
def test_english_words_with_accents_are_not_practice_language(word):
    goal = f"Say that you want a {word} and two tickets for tomorrow morning."

    assert _problem(goal) is None


# --- 4: no repeat --------------------------------------------------------------------------


@pytest.mark.parametrize(
    "earlier",
    [GOAL, GOAL.upper(), "Say you would like two tickets to Seville tomorrow morning."],
)
def test_a_goal_in_nearly_the_same_words_is_a_repeat(earlier):
    assert _problem(earlier=("Say hello to the clerk.", earlier)) == GoalProblem.REPEAT


def test_a_goal_about_the_same_place_is_no_repeat():
    earlier = ("Ask what time the first train to Seville leaves tomorrow.",)

    assert _problem(earlier=earlier) is None


@pytest.mark.parametrize(
    ("earlier", "goal"),
    [
        ("Ask what time the train arrives.", "Ask what time the train leaves."),
        ("Ask how much the red shirt costs.", "Ask how much the blue shirt costs."),
        ("Ask for a red shirt.", "Ask for a blue shirt."),
        ("Ask how long the tour takes.", "Ask how much the tour costs."),
        (
            "Ask how much a return ticket to Madrid is.",
            "Ask where you can get a return ticket to Madrid.",
        ),
        ("Ask how long the trip to Seville is.", "Ask when the trip to Seville is."),
        (
            "Ask how much the soup and the salad are.",
            "Say that you want a soup and a salad.",
        ),
        ("Ask if you can pay by card.", "Say that you will pay by card."),
        (
            "Say that you want a red shirt in size 40.",
            "Say that you want a blue shirt in size 40.",
        ),
    ],
)
def test_a_different_question_about_the_same_thing_is_no_repeat(earlier, goal):
    assert repeated_goal(goal, (earlier,)) is None


@pytest.mark.parametrize(
    ("earlier", "goal"),
    [
        ("Ask what time the first train leaves.", "Ask when the first train leaves."),
        ("Ask which platform the train is on.", "Ask what platform the train is on."),
        ("Ask what the red shirt costs.", "Ask how much the red shirt costs."),
        ("Ask for a table by the window.", "Say that you want a table by the window."),
        ("Ask where the station is.", "Say that you want to know where the station is."),
        ("Ask if breakfast is included.", "Ask whether breakfast is included."),
        ("Ask for a small red shirt in size 40.", "Say that you want a red shirt in size 40."),
        ("Say you want a red shirt in size 40.", "Say you want a shirt in size 40."),
        (
            "Say that you want to book a quiet table.",
            "Say that you want to book a calm quiet table.",
        ),
    ],
)
def test_the_same_thing_asked_in_another_way_is_a_repeat(earlier, goal):
    assert repeated_goal(goal, (earlier,)) == earlier


def test_the_goal_that_was_repeated_is_known():
    assert repeated_goal(GOAL, ("Say hello to the clerk.", GOAL.upper())) == GOAL.upper()


def test_what_a_question_asks_for_is_still_a_detail():
    goal = "Ask what time the first train leaves."

    assert _problem(goal, ("when: what time", "what: the first train")) is None


# --- the natural end -----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("goal", "details"),
    [
        (
            "Say goodbye, and that you will come back on Friday.",
            ("what: come back", "when: on Friday"),
        ),
        ("Ask where you can find a taxi near the station.", ("what: a taxi", "where: the station")),
    ],
)
def test_a_farewell_with_a_detail_and_a_new_need_pass(goal, details):
    assert _problem(goal, details, line="Aquí tiene sus billetes. ¡Buen viaje!") is None
