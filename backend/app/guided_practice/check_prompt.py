"""The prompt that asks what an attempt got across (012 research R9).

One yes or no for each part of the goal, with the part itself as the key. The worked examples are
in a language of their own, so no practice language is treated in a special way.
"""

from collections.abc import Mapping
from dataclasses import dataclass

from app.guided_practice.services.goal_act import Act
from app.practice_languages import ConversationLanguages

_ACT_QUESTIONS = {
    Act.QUESTION: "do they ask a question about it, instead of asking for something or telling it?",
    Act.YES: "do they say yes or agree, in any words?",
    Act.NO: "do they say no or refuse, in any words?",
}
_ACT_RULE = (
    "- The goal is also about what the learner does with these words: {act}. The right details "
    "are not enough for that key."
)
_ACTS_IN_WORDS = {
    Act.QUESTION: "they ask a question",
    Act.YES: "they say yes",
    Act.NO: "they say no",
}


@dataclass(frozen=True)
class CheckRequest:
    goal: str
    said: str
    languages: ConversationLanguages
    detail_keys: Mapping[str, str]
    """Each key, with the words of the goal that it stands for."""
    act: Act | None
    language_key: str

    @property
    def keys(self) -> tuple[str, ...]:
        act_keys = () if self.act is None else (self.act.value,)
        return (*self.detail_keys, *act_keys, self.language_key)


def check_schema(request: CheckRequest) -> dict:
    return {
        "type": "object",
        "properties": {key: {"type": "boolean"} for key in request.keys},
        "required": list(request.keys),
    }


def check_prompt(request: CheckRequest) -> str:
    examples = _EXAMPLES if request.act is None else f"{_EXAMPLES}\n\n{_QUESTION_EXAMPLE}"
    return "\n\n".join(
        (_task(request), _questions(request), _rules(request), examples, _attempt(request))
    )


def _task(request: CheckRequest) -> str:
    target = request.languages.target_name
    return (
        f"A learner of {target} was told what they want to say, and said it in their own words. "
        "Decide what a listener would understand from those words."
    )


def _questions(request: CheckRequest) -> str:
    target, native = request.languages.target_name, request.languages.native_name
    lines = [f'- {key}: do they get across "{text}"?' for key, text in request.detail_keys.items()]
    if request.act is not None:
        lines.append(f"- {request.act.value}: {_ACT_QUESTIONS[request.act]}")
    lines.append(f"- {request.language_key}: are their words in {target}, and not in {native}?")
    return "Answer true or false for each key:\n" + "\n".join(lines)


def _rules(request: CheckRequest) -> str:
    lines = [
        "Rules:",
        "- Judge the meaning only. Other words for the same thing are true.",
        "- Grammar, spelling, accents, word order and politeness do not matter.",
        "- Answer false when that part was left out, or when they said something else instead.",
        "- Answer true when that part was said. Also true when you are not sure.",
    ]
    if request.act is not None:
        lines.append(_ACT_RULE.format(act=_ACTS_IN_WORDS[request.act]))
    return "\n".join(lines)


def _attempt(request: CheckRequest) -> str:
    return (
        "Now the real one. Answer with JSON that has exactly these keys: "
        f"{', '.join(request.keys)}.\n"
        f'Goal: {request.goal}\nLearner: """{request.said}"""'
    )


_EXAMPLES = """Examples, for a learner of French:

Goal: Say that you need three stamps for Canada.
Learner: "Je besoin trois timbre pour le Canada."
{"three_stamps": true, "canada": true, "in_french": true}

Goal: Say that you lost your umbrella on the bus yesterday.
Learner: "Hier j'ai oublié mon parapluie, je crois que c'était dans l'autobus."
{"your_umbrella": true, "the_bus": true, "yesterday": true, "in_french": true}

Goal: Say that you need three stamps for Canada.
Learner: "Bonjour, je voudrais trois timbres."
{"three_stamps": true, "canada": false, "in_french": true}

Goal: Say that you will bring a cake on Sunday.
Learner: "J'apporte un gâteau samedi."
{"a_cake": true, "sunday": false, "in_french": true}

Goal: Say that you will bring a cake on Sunday.
Learner: "I'll come on Sunday with a cake."
{"a_cake": true, "sunday": true, "in_french": false}"""

_QUESTION_EXAMPLE = """Goal: Ask when the museum closes on Sunday.
Learner: "Je veux aller au musée dimanche."
{"the_museum": true, "sunday": true, "asks_a_question": false, "in_french": true}"""
