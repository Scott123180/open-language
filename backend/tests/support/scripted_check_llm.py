"""A StructuredLLMProvider that judges attempts as a test says, and when it says so."""

import json
import threading
from dataclasses import dataclass, field

from app.services.llm.base import ChatMessage, LLMError, StructuredLLMProvider


def judged(*false_keys: str) -> str:
    """An answer that says no to these questions. A key that is left out means yes."""
    return json.dumps(dict.fromkeys(false_keys, False))


@dataclass
class Held:
    """An answer that waits until the test lets it go."""

    answer: str | LLMError
    has_started: threading.Event = field(default_factory=threading.Event)
    may_finish: threading.Event = field(default_factory=threading.Event)

    def wait(self) -> str | LLMError:
        self.has_started.set()
        assert self.may_finish.wait(10)
        return self.answer


class ScriptedCheckLLM(StructuredLLMProvider):
    def __init__(self, *answers: str | LLMError | Held) -> None:
        self.answers = list(answers)
        self.prompts: list[str] = []
        self.schemas: list[dict] = []

    def chat_json(self, messages: list[ChatMessage], schema: dict) -> str:
        self.prompts.append(messages[-1].content)
        self.schemas.append(schema)
        answer = self.answers.pop(0)
        if isinstance(answer, Held):
            answer = answer.wait()
        if isinstance(answer, LLMError):
            raise answer
        return answer
