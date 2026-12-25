"""The prompts that write a goal and its hints (012 research R11 and R12)."""

from dataclasses import dataclass

from app.conversation_levels import LEVEL_CATALOG, ConversationLevel, with_learner_text_rules
from app.guided_practice.services.goal_rules import (
    DETAIL_KINDS,
    LEVELS_OF_ONE_SENTENCE,
    MAX_DETAILS,
    MAX_WORDS_BY_LEVEL,
    MIN_DETAILS,
    GoalFault,
    GoalProblem,
)
from app.guided_practice.services.hint_rules import (
    MAX_PAIRS,
    MIN_PAIRS,
    USEFUL_WORD_LETTERS,
    HintProblem,
)
from app.practice_languages import ConversationLanguages

EARLIER_GOALS_IN_PROMPT = 8
"""Enough for the model to move on. Code compares a new goal with all of them."""

GOAL_SCHEMA = {
    "type": "object",
    "properties": {
        "goal": {"type": "string"},
        "details": {
            "type": "array",
            "minItems": MIN_DETAILS,
            "maxItems": MAX_DETAILS,
            "items": {"type": "string"},
        },
    },
    "required": ["goal", "details"],
}

HINT_SCHEMA = {
    "type": "object",
    "properties": {
        "phrase": {"type": "string"},
        "words": {
            "type": "array",
            "minItems": MIN_PAIRS,
            "maxItems": MAX_PAIRS,
            "items": {
                "type": "object",
                "properties": {"word": {"type": "string"}, "meaning": {"type": "string"}},
                "required": ["word", "meaning"],
            },
        },
    },
    "required": ["phrase", "words"],
}

_WHAT_WAS_WRONG = {
    GoalProblem.UNREADABLE: "it was not the JSON object asked for",
    GoalProblem.NO_VERB: "the goal must start with Say, Ask or Tell",
    GoalProblem.TOO_LONG: "the goal was too long",
    GoalProblem.JOINED: (
        "the goal joined a statement and a question. Keep only one of them, with two details"
    ),
    GoalProblem.TOO_FEW_DETAILS: (
        "the goal needs two or three separate details, each copied word for word from the goal"
    ),
    GoalProblem.PRACTICE_LANGUAGE: "the goal held words that were not in the learner's language",
    GoalProblem.REPEAT: "the goal repeated an earlier one",
}


@dataclass(frozen=True)
class GoalRequest:
    """The scene and the moment in it that a goal is written for."""

    scenario_title: str
    scenario_description: str
    partner_role: str
    languages: ConversationLanguages
    level: ConversationLevel
    partner_line: str
    learner_line: str | None
    earlier_goals: tuple[str, ...]


def goal_prompt(request: GoalRequest) -> str:
    sections = (_task(request), _scene(request), _moment(request), _rules(request), _ANSWER)
    return with_learner_text_rules("\n\n".join(sections), request.level)


def rewrite_prompt(prompt: str, answer: str, fault: GoalFault) -> str:
    # Named, because the prompt lists only the latest goals and this one may be older.
    which = "" if fault.repeated is None else f': "{fault.repeated}"'
    return (
        f"{prompt}\n\nYour last answer was:\n{answer}\n"
        f"It cannot be used: {_WHAT_WAS_WRONG[fault.problem]}{which}. Write a different goal that follows "
        "every rule."
    )


def _task(request: GoalRequest) -> str:
    target, native = request.languages.target_name, request.languages.native_name
    return (
        f"A learner of {target} practises a role-play. After each line of their partner, you tell "
        f"them in {native} what they want to say next, and they work out how to say it in {target}. "
        "Write that one goal."
    )


def _scene(request: GoalRequest) -> str:
    return (
        f"Scene: {request.scenario_title} — {request.scenario_description}\n"
        f"These are the partner's instructions, not the learner's: {request.partner_role}\n"
        "The learner is the other person in the scene."
    )


def _moment(request: GoalRequest) -> str:
    lines = [f"Goals already used:\n{_earlier(request.earlier_goals)}"]
    if request.learner_line is not None:
        lines.append(f'The learner said: """{request.learner_line}"""')
    lines.append(f'The partner has just said: """{request.partner_line}"""')
    return "\n".join(lines)


def _earlier(goals: tuple[str, ...]) -> str:
    latest = goals[-EARLIER_GOALS_IN_PROMPT:]
    return "\n".join(f"- {goal}" for goal in latest) or "- none"


def _rules(request: GoalRequest) -> str:
    target, native = request.languages.target_name, request.languages.native_name
    return "\n".join(
        (
            "Rules:",
            f"- Write the goal in {native} only. No {target} words, except names.",
            "- Start with Say, Ask or Tell, and speak to the learner as you: "
            '"Say that you want…", "Ask what time…".',
            "- It answers the partner's last line, or moves the scene on.",
            "- Give it two or three specific details that you make up, such as a time, a place or "
            "a number. Yes, no or any single word must not be enough to meet it.",
            "- Do not repeat a goal already used, also not in other words.",
            "- If the partner is saying goodbye, or the learner already has what the scene is "
            "about, write a farewell with a detail, such as "
            '"Say goodbye, and that you will come back on Friday.", or a likely new need.',
            _level_rule(request.level),
        )
    )


def _level_rule(level: ConversationLevel) -> str:
    label = LEVEL_CATALOG[level].label
    max_words = MAX_WORDS_BY_LEVEL.get(level)
    if max_words is None:
        return f"- The learner's level is {label}."
    return (
        f"- The learner's level is {label}: one short sentence must be enough to say it. "
        "Give the learner one thing to say, either one statement or one question, never both "
        "joined. That one thing still has at least two details, so that one word is not enough. "
        f"The goal has at most {max_words} words."
    )


_ANSWER = (
    'Answer with JSON: {"goal": "…", "details": ["kind: words", "kind: words"]}\n'
    "Each detail is one thing that the learner must get across, copied word for word from the "
    f"goal. Its kind is one of: {', '.join(DETAIL_KINDS)}.\n"
    'Two things joined by "and" are two details: "what: an umbrella" and "what: a street '
    'map". So a goal never holds more than three things.\n'
    'Leave out the word before a place or a time: "where: Madrid", not "where: to Madrid".\n'
    'Example: {"goal": "Say that you want two tickets for tomorrow morning.", '
    '"details": ["how many: two tickets", "when: tomorrow morning"]}'
)

_WHAT_WAS_WRONG_WITH_HINTS = {
    HintProblem.UNREADABLE: "it was not the JSON object asked for",
    HintProblem.TOO_SHORT: "the phrase was a single word",
    HintProblem.TOO_FEW_WORDS: (
        "it needs two or three different useful words, each copied exactly from the phrase"
    ),
    HintProblem.SEVERAL_SENTENCES: (
        "the phrase was more than one sentence. Say all of it in one short, simple sentence"
    ),
}


@dataclass(frozen=True)
class HintRequest:
    """The goal that a learner wants help with, and the line it answers."""

    goal: str
    partner_line: str | None
    languages: ConversationLanguages
    level: ConversationLevel


def hint_prompt(request: HintRequest) -> str:
    sections = (_hint_task(request), _hint_moment(request), _hint_rules(request), _HINT_ANSWER)
    prompt = with_learner_text_rules("\n\n".join(sections), request.level)
    # After the level's rules, whose "one idea per sentence" would otherwise split the phrase.
    return prompt + _ONE_SENTENCE if request.level in LEVELS_OF_ONE_SENTENCE else prompt


def hint_rewrite_prompt(prompt: str, answer: str, problem: HintProblem) -> str:
    return (
        f"{prompt}\n\nYour last answer was:\n{answer}\n"
        f"It cannot be used: {_WHAT_WAS_WRONG_WITH_HINTS[problem]}. Write it again and follow "
        "every rule."
    )


def _hint_task(request: HintRequest) -> str:
    target, native = request.languages.target_name, request.languages.native_name
    return (
        f"A learner of {target} practises a role-play. They were told in {native} what they want "
        f"to say, and need help to say it in {target}. Write one way to say it, and pick the "
        "words that help most."
    )


def _hint_moment(request: HintRequest) -> str:
    goal = f'What the learner wants to say: """{request.goal}"""'
    if request.partner_line is None:
        return goal
    return f'Their partner has just said: """{request.partner_line}"""\n{goal}'


def _hint_rules(request: HintRequest) -> str:
    target, native = request.languages.target_name, request.languages.native_name
    return "\n".join(
        (
            "Rules:",
            f"- phrase: exactly what the learner says to their partner, in {target} only, in "
            "their own voice. It gets across every detail of what they want to say, and adds "
            "nothing else.",
            f"- words: two or three key words or short expressions of the phrase, each with its "
            f"meaning in {native}. Copy each exactly as it stands in the phrase.",
            "- Pick words that carry the meaning, one for each detail if you can. Never pick only "
            "an article or a preposition, a name, or the whole phrase.",
            f"- Pick words of at least {USEFUL_WORD_LETTERS} letters. Pick a shorter "
            "one only if the phrase has nothing better.",
        )
    )


_ONE_SENTENCE = (
    "\n- The phrase is one sentence with every detail in it, even if that takes a few words more. "
    "Only a short yes, no, greeting or goodbye may stand before it."
)

_HINT_ANSWER = (
    'Answer with JSON: {"phrase": "…", "words": [{"word": "…", "meaning": "…"}, '
    '{"word": "…", "meaning": "…"}]}'
)
