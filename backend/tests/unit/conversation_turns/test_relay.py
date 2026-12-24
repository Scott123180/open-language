"""012 T055: a reply relayed as the model produces it (FR-026, FR-071; api §3)."""

import json
import threading

from app.conversation_turns import EngineTurn, SavedReply, relay_live_reply
from app.services.conversation import SavedTurn, SessionKey, SessionKind, TurnRequest
from app.services.llm.base import LLMError

KEY = SessionKey(SessionKind.ROLEPLAY, "7")
SAID = (SavedTurn("m8", "user", "Hola"),)
WAIT_SECONDS = 2


class LiveEngine:
    """Streams scripted tokens; a `threading.Event` among them is waited for, an error raised."""

    def __init__(self, *script) -> None:
        self._script = script
        self.acknowledged: list[tuple[SessionKey, str]] = []
        self.has_ended = threading.Event()

    def stream_live(self, _provider, _request):
        try:
            for step in self._script:
                if isinstance(step, Exception):
                    raise step
                if isinstance(step, threading.Event):
                    step.wait(WAIT_SECONDS)
                    continue
                yield step
        finally:
            self.has_ended.set()

    def acknowledge(self, key, turn_id) -> None:
        self.acknowledged.append((key, turn_id))


class Store:
    """Keeps what it is asked to persist; answers None when the reply came too late."""

    def __init__(self, is_superseded: bool = False) -> None:
        self._is_superseded = is_superseded
        self.contents: list[str] = []

    def __call__(self, content: str) -> SavedReply | None:
        if self._is_superseded:
            return None
        self.contents.append(content)
        return SavedReply("m9", {"done": True, "message_id": 9})


def _turn(engine) -> EngineTurn:
    return EngineTurn(engine, provider=None, request=TurnRequest(KEY, "prompt", SAID, None, None))


def _payload(frame: str) -> dict:
    return json.loads(frame.removeprefix("data: "))


async def _frames(engine, store) -> list[dict]:
    return [_payload(frame) async for frame in relay_live_reply(_turn(engine), store)]


async def test_each_token_is_sent_before_the_next_is_made():
    rest = threading.Event()
    frames = relay_live_reply(_turn(LiveEngine("Buenos", rest, " días")), Store())

    first = await anext(frames)

    assert not rest.is_set()
    assert _payload(first) == {"token": "Buenos"}
    rest.set()
    await frames.aclose()


async def test_a_finished_reply_is_stored_acknowledged_and_announced():
    engine, store = LiveEngine("Buenos", " días"), Store()

    frames = await _frames(engine, store)

    assert frames == [{"token": "Buenos"}, {"token": " días"}, {"done": True, "message_id": 9}]
    assert store.contents == ["Buenos días"]
    assert engine.acknowledged == [(KEY, "m9")]


async def test_a_failure_part_way_stores_nothing():
    engine, store = LiveEngine("Buenos", LLMError("gone", "The model stopped.")), Store()

    frames = await _frames(engine, store)

    assert frames == [{"token": "Buenos"}, {"error": "The model stopped."}]
    assert (store.contents, engine.acknowledged) == ([], [])


async def test_a_superseded_reply_says_so_and_is_not_acknowledged():
    engine = LiveEngine("Buenos")

    frames = await _frames(engine, Store(is_superseded=True))

    assert frames[-1] == {"done": True, "message_id": None, "is_superseded": True}
    assert engine.acknowledged == []


async def test_a_client_that_leaves_stops_the_model_and_stores_nothing():
    engine, store = LiveEngine("Buenos", *[" días"] * 1000), Store()
    frames = relay_live_reply(_turn(engine), store)
    await anext(frames)

    await frames.aclose()

    assert engine.has_ended.wait(WAIT_SECONDS)
    assert store.contents == []
