"""012: no learner message is ever announced without the pause as it was before it (FR-027).

A client that leaves at the first frame must not leave a message whose redo starts from 0 tries.
"""

import pytest

from app.corrections.services.sqlite_storage import SQLiteCorrectionStorageProvider
from app.corrections.services.storage import PauseCounters
from app.main import app
from tests.support.leaving_client import post_and_leave
from tests.support.podcast_harness import EPISODES, podcast_harness

ONE_TRY = PauseCounters(1, awaiting_clarification=False)
BODY = {"content": "Yo tener", "input_source": "keyboard"}


@pytest.fixture
def harness(tmp_path):
    with podcast_harness(tmp_path) as podcast:
        yield podcast


def _role_play(harness) -> tuple[int, str]:
    body = {"scenario_id": "order-at-restaurant"}
    conversation_id = harness.client.post("/api/conversations", json=body).json()["id"]
    return conversation_id, f"/api/chat/{conversation_id}/message"


def _episode(harness) -> tuple[int, str]:
    episode_id = harness.legacy_episode("one_host")
    harness.stream(episode_id, "next")
    return episode_id, f"{EPISODES}/{episode_id}/message"


@pytest.mark.parametrize("spec_version", ["2.3", "2.4"])
@pytest.mark.parametrize("start", [_role_play, _episode])
async def test_a_client_that_leaves_at_the_first_frame_leaves_the_saved_pause(
    harness, start, spec_version
):
    conversation_id, path = start(harness)
    corrections = SQLiteCorrectionStorageProvider(harness.session())
    corrections.set_pause_state(conversation_id, attempts=1, awaiting_clarification=False)

    [saved] = await post_and_leave(app, path, BODY, 1, spec_version)

    assert saved["event"] == "user_message_saved"
    assert corrections.get_pause_before(saved["message_id"]) == ONE_TRY
