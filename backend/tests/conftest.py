"""Points every test run at temporary files, before anything imports the app.

`app.database` builds its engine on import and the app's start-up migrates that database, so the
setting must be in place first. Pytest imports this file before any test module.
Claude's session logs are named by conversation id, so a run must not write beside the learner's.
"""

import os
import tempfile

_scratch_folder = tempfile.TemporaryDirectory(
    prefix="open-language-tests-", ignore_cleanup_errors=True
)
os.environ["OPEN_LANGUAGE_DB_PATH"] = os.path.join(_scratch_folder.name, "app.db")
os.environ["OPEN_LANGUAGE_CLAUDE_WORKDIR"] = os.path.join(_scratch_folder.name, "claude-workdir")
os.environ["OPEN_LANGUAGE_CLAUDE_LOG_DIR"] = os.path.join(_scratch_folder.name, "claude-logs")
