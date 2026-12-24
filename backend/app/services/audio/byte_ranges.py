"""Reading a `Range` header for audio already in memory (RFC 9110 §14).

Safari plays an `<audio>` source only if its first request, for the first two bytes, is answered
with just those bytes.
"""

import re
from dataclasses import dataclass

_SINGLE_RANGE = re.compile(r"bytes=([0-9]{0,18})-([0-9]{0,18})", re.IGNORECASE)
"""One range only: several at once may be ignored, and no player asks for them."""


class RangeNotSatisfiableError(Exception):
    """The range lies outside the file. Ask for bytes before its end."""


@dataclass(frozen=True, slots=True)
class ByteRange:
    """The first and last byte asked for, both included."""

    first: int
    last: int


def requested_range(header: str | None, size: int) -> ByteRange | None:
    """The part of a `size`-byte file asked for; None for all of it or an unreadable header."""
    match = _SINGLE_RANGE.fullmatch(header or "")
    if match is None or match.groups() == ("", ""):
        return None
    first, last = match.groups()
    if not first:
        return _satisfiable(ByteRange(max(size - int(last), 0), size - 1), size)
    if last and int(last) < int(first):
        return None
    end = min(int(last), size - 1) if last else size - 1
    return _satisfiable(ByteRange(int(first), end), size)


def _satisfiable(byte_range: ByteRange, size: int) -> ByteRange:
    if byte_range.first >= size:
        raise RangeNotSatisfiableError(f"The file has {size} bytes.")
    return byte_range
