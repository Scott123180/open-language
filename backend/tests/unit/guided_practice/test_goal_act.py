"""012 T118: the act that details alone cannot tell, read from a goal's first words (R9)."""

import pytest

from app.guided_practice.services.goal_act import Act, act_of


@pytest.mark.parametrize(
    ("goal", "words"),
    [
        ("Ask what time the next train leaves.", "Ask what"),
        ("Ask when breakfast starts.", "Ask when"),
        ("Ask how much the red shirt costs.", "Ask how"),
        ("Ask if you can pay by card.", "Ask if"),
        ("ask whether the room has a balcony.", "ask whether"),
        ("Ask which platform the train leaves from.", "Ask which"),
        ("Ask the waiter where the terrace is.", "Ask the waiter where"),
    ],
)
def test_a_goal_that_asks_something_is_a_question(goal, words):
    found = act_of(goal)

    assert (found.act, goal[found.start : found.end]) == (Act.QUESTION, words)


@pytest.mark.parametrize(
    ("goal", "act", "words"),
    [
        ("Say yes, and that you want two beds.", Act.YES, "Say yes"),
        ("Say yes to the dessert and ask for coffee.", Act.YES, "Say yes"),
        ("Say no, and that you will eat outside.", Act.NO, "Say no"),
        ("Say no and ask for the bill.", Act.NO, "Say no"),
    ],
)
def test_a_goal_that_begins_with_yes_or_no_has_that_act(goal, act, words):
    found = act_of(goal)

    assert (found.act, goal[found.start : found.end]) == (act, words)


@pytest.mark.parametrize(
    "goal",
    [
        "Say that you want two tickets for tomorrow.",
        "Say that you do not want sugar in your coffee.",
        "Ask for a table by the window at eight.",
        "Ask to see the menu and the wine list.",
        "Say that nobody told you when the train leaves.",
        "Say not to put sugar or milk in the coffee.",
        "Say no sugar and no milk in your coffee.",
        "Tell the waiter that you are allergic to nuts.",
    ],
)
def test_other_goals_have_no_act(goal):
    assert act_of(goal) is None
