from concurrent.futures import ThreadPoolExecutor

import pytest

from app.main import app
from app.services.factory import get_meaning_check, get_meaning_check_llm
from tests.support.guided_harness import guided_harness
from tests.support.guided_table import GuidedTable
from tests.support.scripted_check_llm import ScriptedCheckLLM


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


@pytest.fixture
def table(practice):
    """The real check over a stub, and room for requests that wait."""
    judge = ScriptedCheckLLM()
    del app.dependency_overrides[get_meaning_check]
    app.dependency_overrides[get_meaning_check_llm] = lambda: judge
    with ThreadPoolExecutor(max_workers=3) as pool:
        table = GuidedTable(practice, judge, pool)
        yield table
        table.release()
