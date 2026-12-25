"""Puts a guided chat into each row of the state table (012 data-model §6).

Every row after the opening starts from one finished exchange, so that there is a message to redo:
`FIRST` met its goal, with two hints open. Slow model calls wait until `release`.
"""

from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass, field
from threading import Event
from typing import Any

from app.services.llm.base import LLMError
from tests.integration.conversation_levels.level_harness import wait_until
from tests.support.guided_harness import GuidedHarness
from tests.support.scripted_check_llm import Held, ScriptedCheckLLM, judged
from tests.support.scripted_goal_llm import PAYMENT, PLATFORM, TICKET_HINTS, TICKETS, hint_answer

OPENING = "Buenos días"
FIRST, SECOND, REDONE = "Dos billetes, por favor.", "¿De qué andén sale?", "Quiero dos billetes."
ALL_SAID, PART_MISSING, IN_ENGLISH = judged(), judged("the_first_train"), judged("in_spanish")
DOWN = LLMError("down", "The model is not running.")
PARTNER_GONE = LLMError("gone", "The model stopped.", can_retry=False)
PLATFORM_HINTS = hint_answer("¿De qué andén sale?", ("qué andén", "which platform"), ("sale", "x"))


@dataclass
class GuidedTable:
    chat: GuidedHarness
    judge: ScriptedCheckLLM
    pool: ThreadPoolExecutor
    _gates: list[Event] = field(default_factory=list)
    _running: Future | None = None

    # --- steps ----------------------------------------------------------------------------

    def exchange(self) -> None:
        self.chat.goals.answers = [TICKETS, TICKET_HINTS, PLATFORM, PLATFORM_HINTS, PAYMENT]
        self.chat.chat("open")
        self.chat.goal()
        self.hint(2)
        self.accepted(FIRST, "first")
        self.chat.chat("reply")

    def hint(self, opened: int, goal: str = "goal") -> dict:
        goal_id = self.chat.state()[goal]["id"]
        return self.chat.guided(f"goals/{goal_id}/hints", {"opened": opened}).json()

    def accepted(self, content: str, attempt_id: str, **changes) -> dict:
        self.judge.answers = [ALL_SAID]
        return self.chat.attempt(content, attempt_id=attempt_id, **changes)

    def judged(self, answer: str | LLMError, content: str = SECOND, **changes) -> dict:
        self.judge.answers = [answer]
        return self.chat.attempt(content, **{"attempt_id": "second", **changes})

    def redo(self, answer: str | LLMError, content: str = REDONE) -> dict:
        redone_id = self.chat.state()["latest_learner_message_id"]
        changes = {"attempt_id": "redo", "replaces_message_id": redone_id}
        return self.judged(answer, content, **changes)

    def swap(self, goal_id: int | None = None) -> dict:
        goal_id = goal_id or self.chat.state()["goal"]["id"]
        return self.chat.guided("goal/swap", {"goal_id": goal_id}).json()

    def cancel(self, attempt_id: str = "redo") -> dict:
        return self.chat.guided(f"attempts/{attempt_id}", method="DELETE").json()

    def press(self, action: str, attempt_id: str) -> dict:
        return self.chat.guided(f"attempts/{attempt_id}/{action}").json()

    def resume(self) -> dict:
        return self.chat.guided("resume").json()

    # --- slow calls -----------------------------------------------------------------------

    def begin_goal(self) -> None:
        self._begin_goal_model(self.chat.goal)

    def begin_hint(self) -> None:
        self._begin_goal_model(self.hint, 1)

    def begin_swap(self) -> None:
        self._begin_goal_model(self.swap)

    def begin_reply(self, action: str = "reply") -> None:
        started = len(self.chat.partner.log)
        self._gates.append(self.chat.partner.gate())
        self._running = self.pool.submit(self.chat.chat, action)
        wait_until(lambda: len(self.chat.partner.log) > started)

    def begin_check(self, step: Callable[..., dict], answer: str = ALL_SAID, *words: str) -> None:
        """`step` is `judged` or `redo`."""
        held = Held(answer)
        self._gates.append(held.may_finish)
        self._running = self.pool.submit(step, held, *words)
        assert held.has_started.wait(5)

    def release(self) -> Any:
        """Let the slow calls end; what the last one was answered."""
        for gate in self._gates:
            gate.set()
        return None if self._running is None else self._running.result(5)

    def _begin_goal_model(self, step: Callable[..., dict], *arguments) -> None:
        self.chat.goals.has_started.clear()
        self._gates.append(self.chat.goals.gate())
        self._running = self.pool.submit(step, *arguments)
        assert self.chat.goals.has_started.wait(5)


# --- the rows ------------------------------------------------------------------------------


def opening_arriving(table: GuidedTable) -> None:
    table.begin_reply("open")


def opening_failed(table: GuidedTable) -> None:
    table.chat.partner.errors = [PARTNER_GONE]
    table.chat.chat("open")


def goal_being_written(table: GuidedTable) -> None:
    table.exchange()
    table.begin_goal()


def goal_failed(table: GuidedTable) -> None:
    table.exchange()
    table.chat.goals.answers.insert(0, DOWN)
    table.chat.guided("goal")


def goal_showing(table: GuidedTable) -> None:
    table.exchange()
    table.chat.goal()
    table.hint(1)


def hint_being_made(table: GuidedTable) -> None:
    table.exchange()
    table.chat.goal()
    table.begin_hint()


def swap_being_made(table: GuidedTable) -> None:
    goal_showing(table)
    table.begin_swap()


def checking(table: GuidedTable) -> None:
    goal_showing(table)
    table.begin_check(table.judged)


def missed(table: GuidedTable) -> None:
    goal_showing(table)
    table.judged(PART_MISSING)


def native(table: GuidedTable) -> None:
    goal_showing(table)
    table.judged(IN_ENGLISH)


def check_failed(table: GuidedTable) -> None:
    goal_showing(table)
    table.judged(DOWN)


def reply_arriving(table: GuidedTable) -> None:
    goal_showing(table)
    table.accepted(SECOND, "second")
    table.begin_reply()


def reply_failed(table: GuidedTable) -> None:
    goal_showing(table)
    table.accepted(SECOND, "second")
    table.chat.partner.errors = [PARTNER_GONE]
    table.chat.chat("reply")


def ended(table: GuidedTable) -> None:
    goal_showing(table)
    table.chat.end()


# --- the rows of an open redo --------------------------------------------------------------


def redo_open(table: GuidedTable) -> None:
    """The server is not told: nothing changes until the new version is sent."""
    goal_showing(table)


def redo_checking(table: GuidedTable) -> None:
    goal_showing(table)
    table.begin_check(table.redo)


def redo_missed(table: GuidedTable) -> None:
    goal_showing(table)
    table.redo(judged("tomorrow_morning"))


def redo_native(table: GuidedTable) -> None:
    goal_showing(table)
    table.redo(IN_ENGLISH)


def redo_failed(table: GuidedTable) -> None:
    goal_showing(table)
    table.redo(DOWN)


def redo_accepted(table: GuidedTable) -> None:
    goal_showing(table)
    table.redo(ALL_SAID)
