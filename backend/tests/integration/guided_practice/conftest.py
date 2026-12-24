import pytest

from tests.support.guided_harness import guided_harness


@pytest.fixture
def practice(tmp_path):
    """A guided conversation that has not been opened yet."""
    with guided_harness(tmp_path) as harness:
        yield harness


@pytest.fixture
def opened(practice):
    """The same conversation, after the partner's opening line."""
    practice.chat("open")
    return practice
