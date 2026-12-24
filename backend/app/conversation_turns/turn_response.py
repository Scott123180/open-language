"""The streamed answer to one turn, which holds the conversation's lock until it ends."""

from collections.abc import AsyncIterator
from contextlib import aclosing

from fastapi.responses import StreamingResponse
from starlette.types import Receive, Scope, Send

from app.conversation_turns.turn_locks import HeldTurn


class TurnResponse(StreamingResponse):
    """Frees the chat however its answer ends, even when the client leaves before the first frame.

    A lock held by the generator alone would then stay locked: a generator that never starts
    never reaches its own clean-up.
    """

    media_type = "text/event-stream"

    def __init__(self, held: HeldTurn, frames: AsyncIterator[str]) -> None:
        super().__init__(frames)
        self._held = held

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        with self._held:
            async with aclosing(self.body_iterator):
                await super().__call__(scope, receive, send)
