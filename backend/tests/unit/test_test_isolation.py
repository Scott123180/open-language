"""012 T001: a test run never opens the learner's own database."""

from pathlib import Path

import pytest

from app import database
from app.config import get_settings

LEARNER_FOLDER = Path.home() / ".open-language"


def test_the_engine_does_not_use_the_learners_database():
    database_file = Path(database._engine.url.database)

    assert not database_file.is_relative_to(LEARNER_FOLDER)


def test_the_configured_database_is_the_one_the_engine_uses():
    assert Path(database._engine.url.database) == get_settings().db_path


@pytest.mark.parametrize("folder", ["claude_workdir", "claude_log_dir"])
def test_claude_never_runs_or_logs_in_the_learners_folder(folder):
    """Session logs are named by conversation id, so a benchmark would truncate the learner's."""
    configured = getattr(get_settings(), folder)

    assert not configured.is_relative_to(LEARNER_FOLDER)
    assert configured.parent == get_settings().db_path.parent
