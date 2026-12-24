"""012: which bytes a `Range` header asks for (RFC 9110 §14), as audio players send it."""

import pytest

from app.services.audio.byte_ranges import ByteRange, RangeNotSatisfiableError, requested_range

SIZE = 100


@pytest.mark.parametrize(
    ("header", "expected"),
    [
        ("bytes=0-1", ByteRange(0, 1)),
        ("bytes=10-", ByteRange(10, 99)),
        ("bytes=-20", ByteRange(80, 99)),
        ("bytes=-500", ByteRange(0, 99)),
        ("bytes=90-500", ByteRange(90, 99)),
        ("Bytes=0-0", ByteRange(0, 0)),
    ],
)
def test_a_single_range_inside_the_file_is_read(header, expected):
    assert requested_range(header, SIZE) == expected


@pytest.mark.parametrize(
    "header", [None, "", "bytes=", "bytes=-", "bytes=5-2", "bytes=0-1,4-5", "items=0-1", "x"]
)
def test_a_header_that_cannot_be_read_is_ignored(header):
    assert requested_range(header, SIZE) is None


@pytest.mark.parametrize("header", ["bytes=100-", "bytes=100-200", "bytes=-0"])
def test_a_range_outside_the_file_is_refused(header):
    with pytest.raises(RangeNotSatisfiableError):
        requested_range(header, SIZE)
