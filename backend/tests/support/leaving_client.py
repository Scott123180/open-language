"""A client that goes away in the middle of a streamed answer.

`TestClient` always reads an answer to its end. This one drives the app over ASGI and leaves at a
chosen point, in both ways a server reports it: a failing `send` (ASGI 2.4) or a disconnect
message while the answer is being sent (ASGI 2.3, which cancels the stream).
"""

import asyncio
import json
from dataclasses import dataclass, field

from starlette.requests import ClientDisconnect

BEFORE_ANY_FRAME = 0
"""Leave as the headers are sent, so the stream's generator never starts."""


@dataclass
class LeavingClient:
    leave_at_frame: int
    spec_version: str
    frames: list[dict] = field(default_factory=list)
    _has_asked: bool = False
    _left: asyncio.Event = field(default_factory=asyncio.Event)

    async def post(self, app, path: str, body: dict) -> list[dict]:
        """POST `body`, leave at the chosen frame, and return the frames seen until then."""
        self._request = json.dumps(body).encode()
        try:
            await app(self._scope(path), self._receive, self._send)
        except (ClientDisconnect, ConnectionResetError):
            assert self._left.is_set()
        return self.frames

    def disconnect(self) -> None:
        """Leave now, whatever the app is doing (ASGI 2.3 only: 2.4 reports it on a send)."""
        self._left.set()

    def _scope(self, path: str) -> dict:
        return {
            "type": "http",
            "asgi": {"version": "3.0", "spec_version": self.spec_version},
            "http_version": "1.1",
            "method": "POST",
            "scheme": "http",
            "path": path,
            "raw_path": path.encode(),
            "query_string": b"",
            "headers": [(b"content-type", b"application/json"), (b"host", b"testserver")],
            "client": ("testclient", 50000),
            "server": ("testserver", 80),
        }

    async def _receive(self) -> dict:
        if not self._has_asked:
            self._has_asked = True
            return {"type": "http.request", "body": self._request, "more_body": False}
        await self._left.wait()
        return {"type": "http.disconnect"}

    async def _send(self, message: dict) -> None:
        if message["type"] == "http.response.body" and message["body"]:
            self.frames.append(json.loads(message["body"].decode().removeprefix("data: ")))
        if len(self.frames) >= self.leave_at_frame:
            await self._leave()

    async def _leave(self) -> None:
        self._left.set()
        if self.spec_version >= "2.4":
            raise ConnectionResetError("the client left")
        await asyncio.Event().wait()


async def post_and_leave(app, path: str, body: dict, leave_at_frame: int, spec_version: str):
    return await LeavingClient(leave_at_frame, spec_version).post(app, path, body)
