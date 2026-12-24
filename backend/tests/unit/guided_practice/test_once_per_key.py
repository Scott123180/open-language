"""012 T072: the same goal, swap or hint is made once, however often it is asked for."""

from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as StillWaiting
from threading import Event

import pytest

from app.guided_practice.services.once_per_key import OncePerKey

SOON = 0.1
LONG = 5


class Goals:
    """What the database would hold, and a slow model that writes to it when told to."""

    def __init__(self) -> None:
        self.saved: dict[int, str] = {}
        self.calls = 0
        self.has_started = Event()
        self.may_finish = Event()

    def read(self, key: int = 1) -> str | None:
        return self.saved.get(key)

    def make_slowly(self) -> str:
        self.calls += 1
        self.has_started.set()
        assert self.may_finish.wait(LONG)
        self.saved[1] = f"goal {self.calls}"
        return self.saved[1]

    def fail_slowly(self) -> str:
        self.calls += 1
        self.has_started.set()
        assert self.may_finish.wait(LONG)
        raise RuntimeError("the model is not running")


@pytest.fixture
def goals() -> Goals:
    return Goals()


@pytest.fixture
def requests():
    with ThreadPoolExecutor(max_workers=2) as pool:
        yield pool


def test_a_saved_result_is_returned_without_making_it_again(goals):
    goals.saved[1] = "saved"

    assert OncePerKey().run(1, goals.read, goals.make_slowly) == "saved"
    assert goals.calls == 0


def test_a_second_caller_waits_and_reads_the_result(goals, requests):
    once = OncePerKey()
    first = requests.submit(once.run, 1, goals.read, goals.make_slowly)
    assert goals.has_started.wait(LONG)
    second = requests.submit(once.run, 1, goals.read, goals.make_slowly)

    with pytest.raises(StillWaiting):
        second.result(SOON)
    goals.may_finish.set()

    assert (first.result(LONG), second.result(LONG)) == ("goal 1", "goal 1")
    assert goals.calls == 1


def test_after_a_failure_the_waiter_tries_itself(goals, requests):
    once = OncePerKey()
    first = requests.submit(once.run, 1, goals.read, goals.fail_slowly)
    assert goals.has_started.wait(LONG)
    second = requests.submit(once.run, 1, goals.read, goals.make_slowly)
    goals.may_finish.set()

    with pytest.raises(RuntimeError):
        first.result(LONG)
    assert second.result(LONG) == "goal 2"


def test_another_key_never_waits(goals, requests):
    once = OncePerKey()
    slow = requests.submit(once.run, 1, goals.read, goals.make_slowly)
    assert goals.has_started.wait(LONG)

    other = requests.submit(once.run, 2, lambda: None, lambda: "other goal")

    assert other.result(LONG) == "other goal"
    goals.may_finish.set()
    slow.result(LONG)
