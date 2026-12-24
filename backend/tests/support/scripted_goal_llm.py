"""A StructuredLLMProvider that writes the goals and hints a test gives it, in order."""

import json
import threading

from app.services.llm.base import ChatMessage, LLMError, StructuredLLMProvider


def goal_answer(goal: str, *details: str) -> str:
    return json.dumps({"goal": goal, "details": list(details)})


TICKETS = goal_answer(
    "Say that you want two tickets to Seville for tomorrow morning.",
    "how many: two tickets",
    "where: Seville",
    "when: tomorrow morning",
)
PLATFORM = goal_answer(
    "Ask which platform the first train leaves from.", "which: platform", "what: the first train"
)
PAYMENT = goal_answer("Say that you will pay by card.", "what: pay", "how: by card")
TOO_VAGUE = goal_answer("Say that you want water.", "what: water")


class ScriptedGoalLLM(StructuredLLMProvider):
    def __init__(self, *answers: str | LLMError) -> None:
        self.answers = list(answers)
        self.prompts: list[str] = []
        self.has_started = threading.Event()
        self._gate: threading.Event | None = None

    def chat_json(self, messages: list[ChatMessage], schema: dict) -> str:
        self.prompts.append(messages[-1].content)
        self.has_started.set()
        if self._gate is not None:
            assert self._gate.wait(timeout=5)
        answer = self.answers.pop(0)
        if isinstance(answer, LLMError):
            raise answer
        return answer

    def gate(self) -> threading.Event:
        """Make every call wait until the returned event is set."""
        self._gate = threading.Event()
        return self._gate


def hint_answer(phrase: str, *words: tuple[str, str]) -> str:
    pairs = [{"word": word, "meaning": meaning} for word, meaning in words]
    return json.dumps({"phrase": phrase, "words": pairs})


TICKET_PHRASE = "Quiero dos billetes a Sevilla para mañana por la mañana."
TICKET_HINTS = hint_answer(
    TICKET_PHRASE, ("dos billetes", "two tickets"), ("mañana por la mañana", "tomorrow morning")
)
ONE_WORD_HINTS = hint_answer(TICKET_PHRASE, ("dos billetes", "two tickets"))
