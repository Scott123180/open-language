"""The prompt that writes a goal (012 research R11). Hints and checks bring their own later."""

from dataclasses import dataclass

from app.conversation_levels import LEVEL_CATALOG, ConversationLevel, with_learner_text_rules
from app.guided_practice.services.goal_rules import (
    DETAIL_KINDS,
    MAX_DETAILS,
    MAX_WORDS_BY_LEVEL,
    MIN_DETAILS,
    GoalProblem,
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

_WHAT_WAS_WRONG = {
    GoalProblem.UNREADABLE: "it was not the JSON object asked for",
    GoalProblem.NO_VERB: "the goal must start with Say, Ask or Tell",
    GoalProblem.TOO_LONG: "the goal was too long",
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


def rewrite_prompt(prompt: str, answer: str, problem: GoalProblem) -> str:
    return (
        f"{prompt}\n\nYour last answer was:\n{answer}\n"
        f"It cannot be used: {_WHAT_WAS_WRONG[problem]}. Write a different goal that follows "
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
        f"The goal has at most {max_words} words."
    )


_ANSWER = (
    'Answer with JSON: {"goal": "…", "details": ["kind: words", "kind: words"]}\n'
    "Each detail is a separate part of the goal that the learner must get across, copied word for "
    f"word from the goal. Its kind is one of: {', '.join(DETAIL_KINDS)}.\n"
    'Example: {"goal": "Say that you want two tickets for tomorrow morning.", '
    '"details": ["how many: two tickets", "when: tomorrow morning"]}'
)
