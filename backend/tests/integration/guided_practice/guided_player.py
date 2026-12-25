"""Plays guided chats and redos through the app's own endpoints, for the benchmarks (012 T148).

It says what a learner could say: the phrase of the goal's hints, every other time with the slips
of someone who types fast. So each goal follows a conversation that makes sense.
"""

import json
import time
import tomllib
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass, field
from itertools import count
from pathlib import Path
from typing import TypeVar

from fastapi.testclient import TestClient
from httpx import Response

from app.guided_practice.services import goal_writer, hint_writer
from app.guided_practice.services.goal_rules import GoalFault
from app.guided_practice.services.hint_rules import HintProblem
from app.services.storage.base import StorageProvider
from tests.integration.guided_practice.goal_scores import GoalRow
from tests.integration.guided_practice.redo_scores import Redo, RedoRow
from tests.integration.guided_practice.turn_scores import ACCEPTED, TurnRow
from tests.integration.practice_languages.text_purity import foreign_words

LEARNERS_LANGUAGE = "en"
ALL_HINTS = 3
PRESSES_OF_RETRY = 3
UNUSABLE_ANSWER = 502
_Result = TypeVar("_Result")


@dataclass(frozen=True)
class SceneEnding:
    language: str
    level: str
    scenario: str
    opening: str
    learner: str
    closings: tuple[str, ...]


def read_scene_endings(path: Path) -> tuple[SceneEnding, ...]:
    chats = tomllib.loads(path.read_text(encoding="utf-8"))["chats"]
    return tuple(SceneEnding(**{**chat, "closings": tuple(chat["closings"])}) for chat in chats)


def as_typed(phrase: str, turn: int) -> str:
    if turn % 2 == 0:
        return phrase
    letters = unicodedata.normalize("NFKD", phrase.lower().lstrip("¿¡"))
    return "".join(letter for letter in letters if not unicodedata.combining(letter))


def timed(step: Callable[[], _Result]) -> tuple[_Result, float]:
    started = time.perf_counter()
    result = step()
    return result, round(time.perf_counter() - started, 1)


@dataclass
class RejectionLog:
    """What the writers refused since it was last asked. The rules themselves are not replaced."""

    goals: list[list[str | None]] = field(default_factory=list)
    details: list[str] = field(default_factory=list)
    """Of the last goal that was good enough. No endpoint tells them."""
    hints: list[str] = field(default_factory=list)

    @classmethod
    def watching(cls, monkeypatch) -> "RejectionLog":
        log = cls()
        judge_goal, judge_hints = goal_writer._goal_or_fault, hint_writer._hints_or_problem
        monkeypatch.setattr(
            goal_writer,
            "_goal_or_fault",
            lambda answer, request: log._keep_goal(answer, judge_goal(answer, request)),
        )
        monkeypatch.setattr(
            hint_writer, "_hints_or_problem", lambda answer: log._keep_hints(judge_hints(answer))
        )
        judge_length = hint_writer._problem_with_length
        monkeypatch.setattr(
            hint_writer,
            "_problem_with_length",
            lambda hints, level: log._keep_hints(judge_length(hints, level)),
        )
        return log

    def _keep_goal(self, answer: str, result):
        if isinstance(result, GoalFault):
            self.goals.append([result.problem.value, _goal_in(answer), result.repeated])
        else:
            self.details = [f"{detail.kind}: {detail.text}" for detail in result.details]
        return result

    def _keep_hints(self, result):
        if isinstance(result, HintProblem):
            self.hints.append(result.value)
        return result

    def take(self) -> tuple[list[list[str | None]], list[str]]:
        taken = self.goals[:], self.hints[:]
        self.goals.clear()
        self.hints.clear()
        return taken


def _goal_in(answer: str) -> str:
    """The refused goal, or the whole answer if there is none to read."""
    try:
        return json.loads(answer)["goal"]
    except (json.JSONDecodeError, KeyError, TypeError):
        return answer


class PlayedChat:
    """One conversation, driven as the client drives it. A failed request ends the run."""

    def __init__(
        self,
        client: TestClient,
        conversation_id: int,
        on_partner_line: Callable[[], None] = lambda: None,
    ) -> None:
        self._client = client
        self._on_partner_line = on_partner_line
        self._id = conversation_id
        self._attempt_ids = count(1)

    @property
    def id(self) -> int:
        return self._id

    def open(self) -> list[dict]:
        return self._stream("open")

    def reply(self) -> list[dict]:
        return self._stream("reply")

    def say(self, content: str, replaces_message_id: int | None = None) -> tuple[int, str]:
        """In role-play: the id of what was said, and the partner's answer."""
        body = {"content": content, "input_source": "keyboard"}
        if replaces_message_id is not None:
            body["replaces_message_id"] = replaces_message_id
        frames = self._stream("message", body)
        return frames[0]["message_id"], "".join(frame.get("token", "") for frame in frames)

    def state(self) -> dict:
        return _ok(self._client.get(self._guided("")))

    def goal(self) -> int:
        """Have the next goal made; how often both of its tries were refused before."""
        for refusals in range(PRESSES_OF_RETRY):
            response = self._client.post(self._guided("/goal"))
            if response.status_code != UNUSABLE_ANSWER:
                _ok(response)
                return refusals
        raise AssertionError(f"No goal after {PRESSES_OF_RETRY} presses of Retry")

    def hints(self) -> dict:
        goal_id = self.state()["goal"]["id"]
        path = self._guided(f"/goals/{goal_id}/hints")
        return _ok(self._client.post(path, json={"opened": ALL_HINTS}))["goal"]["hints"]

    def attempt(self, content: str) -> dict:
        body = {
            "attempt_id": f"attempt-{next(self._attempt_ids)}",
            "round": self.state()["round"],
            "content": content,
            "input_source": "keyboard",
        }
        return _ok(self._client.post(self._guided("/attempts"), json=body))

    def continue_as_said(self, attempt_id: str) -> dict:
        return _ok(self._client.post(self._guided(f"/attempts/{attempt_id}/continue")))

    def lines(self) -> list[dict]:
        return _ok(self._client.get(f"/api/conversations/{self._id}/messages"))

    def summary(self) -> list[str]:
        """Every point, in both languages."""
        points = _ok(self._client.get(f"/api/conversations/{self._id}/summary"))["points"]
        return [point[key] for point in points for key in ("conversation_language", "english")]

    def _guided(self, action: str) -> str:
        return f"/api/guided/{self._id}{action}"

    def _stream(self, action: str, body: dict | None = None) -> list[dict]:
        self._on_partner_line()
        response = self._client.post(f"/api/chat/{self._id}/{action}", json=body)
        assert response.status_code == 200, response.text
        lines = response.text.splitlines()
        frames = [json.loads(line[len("data: ") :]) for line in lines if line.startswith("data: ")]
        assert frames[-1].get("done"), frames[-1]
        return frames


def _ok(response: Response):
    assert response.status_code == 200, f"{response.status_code}: {response.text}"
    return response.json()


@dataclass(frozen=True)
class GoalPlayer:
    chat: PlayedChat
    rejections: RejectionLog
    group: int
    language: str
    level: str
    scenario: str

    def play(self, goals: int) -> list[GoalRow]:
        """The partner is the model. It is not asked for an answer to the last goal."""
        self.chat.open()
        rows = []
        for turn in range(goals):
            if turn > 0:
                self.chat.reply()
            rows.append(self._answered_goal(turn, is_ending=False))
        return rows

    def play_ending(
        self, storage: StorageProvider, ending: SceneEnding, goals: int
    ) -> list[GoalRow]:
        """The partner's lines are written, so that every one of them ends the scene."""
        storage.save_opening(self.chat.id, ending.opening)
        said = storage.save_message(self.chat.id, "user", ending.learner)
        rows = []
        for turn, closing in enumerate(ending.closings[:goals]):
            storage.save_reply_to(said.id, closing)
            rows.append(self._answered_goal(turn, is_ending=True))
            said = storage.get_messages(self.chat.id)[-1]
        return rows

    def _answered_goal(self, turn: int, is_ending: bool) -> GoalRow:
        lines = self.chat.lines()
        goal, hints = self._goal(), self._hints()
        self.chat.attempt(as_typed(hints["phrase"], turn))
        return GoalRow(
            group=self.group,
            language=self.language,
            level=self.level,
            scenario=self.scenario,
            is_ending=is_ending,
            learner_line=lines[-2]["content"] if len(lines) > 1 else None,
            partner_line=lines[-1]["content"],
            **goal,
            **hints,
        )

    def _goal(self) -> dict:
        self.rejections.take()
        refusals, seconds = timed(self.chat.goal)
        text = self.chat.state()["goal"]["text"]
        return {
            "goal": text,
            "details": self.rejections.details,
            "rejected": self.rejections.take()[0],
            "refusals": refusals,
            "practice_words": foreign_words(text, LEARNERS_LANGUAGE, (self.language,)),
            "goal_seconds": seconds,
        }

    def _hints(self) -> dict:
        hints, seconds = timed(self.chat.hints)
        phrase = hints["phrase"]
        return {
            "phrase": phrase,
            "english_words": foreign_words(phrase, self.language, (LEARNERS_LANGUAGE,)),
            "hint_words": [pair["word"] for pair in hints["words"]],
            "hints_rejected": self.rejections.take()[1],
            "hint_seconds": seconds,
        }


def play_turn(chat: PlayedChat, rejections: RejectionLog, group: int, language: str) -> TurnRow:
    """One turn with a goal showing. Its answer is ready before the clock starts."""
    answer = chat.hints()["phrase"]
    rejections.take()
    state, check_seconds = timed(lambda: chat.attempt(answer))
    verdict = ACCEPTED
    if state["attempt"] is not None:
        verdict = state["attempt"]["state"]
        chat.continue_as_said(state["attempt"]["attempt_id"])
    _frames, reply_seconds = timed(chat.reply)
    _refusals, goal_seconds = timed(chat.goal)
    rewrites = len(rejections.take()[0])
    return TurnRow(group, language, verdict, check_seconds, reply_seconds, goal_seconds, rewrites)


def play_redo(
    chat: PlayedChat, redo: Redo, follow_ups: tuple[str, ...], group: int, language: str
) -> RedoRow:
    """The fact is said and answered, then replaced; the partner speaks three more times."""
    said_id, old_reply = chat.say(redo.fact)
    _new_id, first = chat.say(redo.instead, replaces_message_id=said_id)
    later = [chat.say(line)[1] for line in follow_ups]
    return RedoRow(
        group=group,
        language=language,
        fact=redo.fact,
        terms=list(redo.terms),
        old_reply=old_reply,
        replies=[first, *later],
        summary=chat.summary(),
    )
