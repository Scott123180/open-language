"""012: an episode is free again however its answer ends (research R8).

A lock that stays held refuses every later line of the episode until the app restarts.
"""

import pytest

from app.main import app
from app.podcasts.services.episode_turns import EpisodeTurns
from app.podcasts.services.turn_policy import TurnPolicy
from app.services.factory import get_turn_locks
from tests.support.leaving_client import BEFORE_ANY_FRAME, post_and_leave
from tests.support.podcast_harness import EPISODES

ACTIONS = ["next", "message", "pass", "end"]
BODY = {"content": "Me encanta este tema.", "input_source": "keyboard"}
MAX_LINES_BEFORE_AN_INVITATION = 12


@pytest.fixture(autouse=True)
def fresh_locks():
    """A lock left held by a failing test must not refuse the next one."""
    yield
    get_turn_locks.cache_clear()


def _path_ready_for(podcast_client, action: str) -> tuple[int, str]:
    """A panel episode in a state that allows `action`, and the action's address."""
    episode_id = podcast_client.start("panel")
    if action in ("message", "pass"):
        _play_until_invited(podcast_client, episode_id)
    return episode_id, f"{EPISODES}/{episode_id}/{action}"


def _play_until_invited(podcast_client, episode_id: int) -> None:
    for _line in range(MAX_LINES_BEFORE_AN_INVITATION):
        if podcast_client.episode(episode_id)["turn"] == "learner":
            return
        podcast_client.stream(episode_id, "next")
    raise AssertionError("the hosts never invited the learner")


@pytest.mark.parametrize("spec_version", ["2.3", "2.4"])
@pytest.mark.parametrize("leave_at_frame", [BEFORE_ANY_FRAME, 1])
@pytest.mark.parametrize("action", ACTIONS)
async def test_a_client_that_leaves_frees_the_episode(
    podcast_client, action, leave_at_frame, spec_version
):
    episode_id, path = _path_ready_for(podcast_client, action)

    await post_and_leave(app, path, BODY, leave_at_frame, spec_version)

    assert not get_turn_locks().is_held(episode_id)


@pytest.mark.parametrize("action", ACTIONS)
def test_an_error_before_the_stream_opens_frees_the_episode(podcast_client, monkeypatch, action):
    episode_id, path = _path_ready_for(podcast_client, action)
    monkeypatch.setattr(EpisodeTurns, "load", _fail)

    with pytest.raises(RuntimeError, match="the disk is full"):
        podcast_client.client.post(path, json=BODY)

    assert not get_turn_locks().is_held(episode_id)


@pytest.mark.parametrize("action", ACTIONS)
def test_an_error_while_the_line_is_chosen_frees_the_episode(podcast_client, monkeypatch, action):
    episode_id, path = _path_ready_for(podcast_client, action)
    monkeypatch.setattr(TurnPolicy, "next_cue", _fail)
    monkeypatch.setattr(TurnPolicy, "end_cue", _fail)

    with pytest.raises(RuntimeError, match="the disk is full"):
        podcast_client.client.post(path, json=BODY)

    assert not get_turn_locks().is_held(episode_id)


def _fail(*_args, **_kwargs):
    raise RuntimeError("the disk is full")
