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
        ("Ask at what time the museum closes.", "Ask at what"),
        ("Ask from which platform the train leaves.", "Ask from which"),
        ("Ask for how long the ticket is valid.", "Ask for how"),
        ("Ask the train driver when the bus leaves.", "Ask the train driver when"),
        ("Ask the train driver from which stop it leaves.", "Ask the train driver from which"),
        ("Ask the woman at the desk if breakfast is ready.", "Ask the woman at the desk if"),
        ("Ask your new neighbour whether the shop is open.", "Ask your new neighbour whether"),
        ("Ask a waiter if the soup is hot.", "Ask a waiter if"),
        ("Ask Ana when the party starts.", "Ask Ana when"),
        ("Ask the waiter for how long the kitchen is open.", "Ask the waiter for how"),
        ("Ask your boss who comes on Friday.", "Ask your boss who"),
        ("Ask the driver which bus stops here.", "Ask the driver which"),
        ("Ask who the table by the window is for.", "Ask who"),
        ("Ask the clerk where the bus for Seville stops.", "Ask the clerk where"),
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
        "Ask for the table where you sat yesterday.",
        "Ask for a room when you arrive on Friday.",
        "Ask for Ana when you arrive on Friday.",
        "Ask the waiter for a table when the terrace opens.",
        "Ask the waiter for water when the soup comes.",
        "Ask the waiter to say when the soup is ready.",
        "Ask your friend to call when the train arrives.",
        "Ask for what you left at the desk, a black umbrella.",
        "Ask for which you paid yesterday, the blue one.",
        "Ask the waiter for what you ordered, the soup.",
        "Ask a friend who speaks German for help with a letter.",
        "Ask the waiter who served you for the bill.",
        "Ask the waiter who served you to bring the bill.",
        "Ask the woman whose bag is red for her seat number.",
        "Ask the shop which sells maps for a map of the old town.",
        "Ask the man who knows what you like for his advice.",
        "Ask to see the menu and the wine list.",
        "Say that nobody told you when the train leaves.",
        "Say not to put sugar or milk in the coffee.",
        "Say no sugar and no milk in your coffee.",
        "Tell the waiter that you are allergic to nuts.",
    ],
)
def test_other_goals_have_no_act(goal):
    assert act_of(goal) is None
