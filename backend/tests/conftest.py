"""Points every test run at a temporary database, before anything imports the app.

`app.database` builds its engine on import and the app's start-up migrates that database, so the
setting must be in place first. Pytest imports this file before any test module.
"""

import os
import tempfile

_scratch_folder = tempfile.TemporaryDirectory(
    prefix="open-language-tests-", ignore_cleanup_errors=True
)
os.environ["OPEN_LANGUAGE_DB_PATH"] = os.path.join(_scratch_folder.name, "app.db")
