from pathlib import Path

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from app.database import Base
from app.services.storage.base import (
    AppSettingsRecord,
    ConversationEndedError,
    LearnerMessageDraft,
    NotLatestMessageError,
    StorageProvider,
)
from app.services.storage.sqlite import SQLiteStorageProvider
from tests.support.scratch_database import make_sessions


def _configure_sqlite(dbapi_conn, _):
    cursor = dbapi_conn.cursor()
    cursor.execute("PRAGMA journal_mode=WAL")
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


@pytest.fixture
def storage(tmp_path: Path) -> StorageProvider:
    db_file = tmp_path / "test.db"
    engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
    )
    event.listen(engine, "connect", _configure_sqlite)
    import app.models.app_settings  # noqa: F401
    import app.models.conversation  # noqa: F401
    import app.models.learning_tool_result  # noqa: F401
    import app.models.message  # noqa: F401
    import app.models.vocabulary_item  # noqa: F401

    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)  # noqa: N806
    session = Session()
    yield SQLiteStorageProvider(session)
    session.close()


def test_create_conversation_get_conversation_round_trip(storage: StorageProvider) -> None:
    conv = storage.create_conversation(
        scenario_id="buy-train-ticket",
        scenario_title="Buy a Train Ticket",
        target_language="es",
        native_language="en",
        llm_model="llama3.1",
    )
    fetched = storage.get_conversation(conv.id)
    assert fetched is not None
    assert fetched.id == conv.id
    assert fetched.scenario_id == "buy-train-ticket"
    assert fetched.status == "active"


def test_save_message_get_messages_ordered(storage: StorageProvider) -> None:
    conv = storage.create_conversation(
        scenario_id="s1",
        scenario_title="S1",
        target_language="es",
        native_language="en",
        llm_model="llama3.1",
    )
    storage.save_message(conv.id, "user", "Hello")
    storage.save_message(conv.id, "assistant", "Hola")
    messages = storage.get_messages(conv.id)
    assert len(messages) == 2
    assert messages[0].role == "user"
    assert messages[1].role == "assistant"
    assert messages[0].created_at <= messages[1].created_at


def test_get_or_create_learning_result_calls_compute_once(storage: StorageProvider) -> None:
    conv = storage.create_conversation(
        scenario_id="s1",
        scenario_title="S1",
        target_language="es",
        native_language="en",
        llm_model="llama3.1",
    )
    msg = storage.save_message(conv.id, "user", "Hello")
    call_count = 0

    def compute():
        nonlocal call_count
        call_count += 1
        return "grammar feedback"

    r1 = storage.get_or_create_learning_result(msg.id, "grammar", None, compute)
    r2 = storage.get_or_create_learning_result(msg.id, "grammar", None, compute)
    assert call_count == 1
    assert r1.result == r2.result == "grammar feedback"


def test_save_vocabulary_item_idempotent(storage: StorageProvider) -> None:
    conv = storage.create_conversation(
        scenario_id="s1",
        scenario_title="S1",
        target_language="es",
        native_language="en",
        llm_model="llama3.1",
    )
    storage.save_vocabulary_item("hola", "hello", "es", "en", conv.id)
    storage.save_vocabulary_item("hola", "hello", "es", "en", conv.id)
    items = storage.list_vocabulary()
    assert len([i for i in items if i.word == "hola" and i.target_language == "es"]) == 1


def test_get_settings_returns_defaults(storage: StorageProvider) -> None:
    settings = storage.get_settings()
    assert isinstance(settings, AppSettingsRecord)
    assert settings.llm_model == "llama3.1:8b"
    assert settings.target_language == "es"
    assert settings.native_language == "en"
    assert settings.suggestion_count == 1


def test_update_settings_changes_field_and_persists(storage: StorageProvider) -> None:
    storage.get_settings()
    updated = storage.update_settings(llm_model="mistral", suggestion_count=3)
    assert updated.llm_model == "mistral"
    assert updated.suggestion_count == 3
    refetched = storage.get_settings()
    assert refetched.llm_model == "mistral"
    assert refetched.suggestion_count == 3


# --- 006: per-language voice memory (T013) --------------------------------------------


def test_storage_provider_declares_save_voice_choice() -> None:
    assert "save_voice_choice" in StorageProvider.__abstractmethods__


def test_sqlite_storage_implements_save_voice_choice(storage: StorageProvider) -> None:
    storage.save_voice_choice("de", "de_DE-kerstin-low")

    assert storage.get_settings().voice_choices == {"de": "de_DE-kerstin-low"}


# --- 012: review before sending (T022) ------------------------------------------------


def test_review_before_sending_is_on_until_the_learner_turns_it_off(
    storage: StorageProvider,
) -> None:
    assert storage.get_settings().review_before_sending is True


def test_review_before_sending_survives_a_new_session(tmp_path: Path) -> None:
    sessions = make_sessions(tmp_path / "review.db")
    with sessions() as first:
        SQLiteStorageProvider(first).update_settings(review_before_sending=False)

    with sessions() as second:
        assert SQLiteStorageProvider(second).get_settings().review_before_sending is False


# --- 012: redo replaces the latest exchange (T044, api §6) ----------------------------


def _start_conversation(storage: StorageProvider) -> int:
    return storage.create_conversation("s1", "S1", "es", "en", "llama3.1").id


def _start_exchange(storage: StorageProvider) -> tuple[int, int, int]:
    """(conversation, learner message, reply), after the partner's opening line."""
    conversation_id = _start_conversation(storage)
    storage.save_message(conversation_id, "assistant", "¿Qué desea?")
    said = storage.save_message(conversation_id, "user", "Quiero un billete")
    reply = storage.save_message(conversation_id, "assistant", "¿Para cuándo?")
    return conversation_id, said.id, reply.id


def _draft(content: str = "Quiero dos billetes") -> LearnerMessageDraft:
    return LearnerMessageDraft(
        content=content,
        input_source="voice",
        transcription_confidence=0.41,
        is_low_confidence=False,
    )


def test_a_redo_returns_the_new_message_and_what_it_withdrew(storage: StorageProvider) -> None:
    conversation_id, said_id, reply_id = _start_exchange(storage)

    replaced = storage.replace_latest_exchange(conversation_id, said_id, _draft())

    message = replaced.message
    assert (message.role, message.content, message.input_source) == (
        "user",
        "Quiero dos billetes",
        "voice",
    )
    assert (message.transcription_confidence, message.is_low_confidence) == (0.41, False)
    assert replaced.withdrawn_message_ids == (said_id, reply_id)


def test_a_redo_leaves_every_earlier_message_as_it_was(storage: StorageProvider) -> None:
    conversation_id, _first_id, _reply_id = _start_exchange(storage)
    second = storage.save_message(conversation_id, "user", "Mañana")
    storage.save_message(conversation_id, "assistant", "Muy bien")
    before = storage.get_messages(conversation_id)[:3]

    replaced = storage.replace_latest_exchange(conversation_id, second.id, _draft("Hoy"))

    assert storage.get_messages(conversation_id) == [*before, replaced.message]


def test_a_message_whose_reply_failed_can_be_redone(storage: StorageProvider) -> None:
    conversation_id = _start_conversation(storage)
    said = storage.save_message(conversation_id, "user", "Hola")

    replaced = storage.replace_latest_exchange(conversation_id, said.id, _draft())

    assert replaced.withdrawn_message_ids == (said.id,)


def test_a_redo_keeps_an_earlier_unanswered_try(storage: StorageProvider) -> None:
    conversation_id = _start_conversation(storage)
    first_try = storage.save_message(conversation_id, "user", "Yo tener hambre")
    retry = storage.save_message(conversation_id, "user", "Yo tengo hambre")

    replaced = storage.replace_latest_exchange(conversation_id, retry.id, _draft())

    kept = [message.id for message in storage.get_messages(conversation_id)]
    assert kept == [first_try.id, replaced.message.id]


def test_ids_only_grow_over_ten_redos(storage: StorageProvider) -> None:
    conversation_id, latest_id, reply_id = _start_exchange(storage)
    used = [latest_id, reply_id]

    for attempt in range(10):
        draft = _draft(f"Intento {attempt}")
        latest_id = storage.replace_latest_exchange(conversation_id, latest_id, draft).message.id
        used += [latest_id, storage.save_message(conversation_id, "assistant", "Bien").id]

    assert used == sorted(set(used))


def test_an_earlier_message_cannot_be_redone(storage: StorageProvider) -> None:
    conversation_id, said_id, _reply_id = _start_exchange(storage)
    storage.save_message(conversation_id, "user", "Mañana")
    before = storage.get_messages(conversation_id)

    with pytest.raises(NotLatestMessageError):
        storage.replace_latest_exchange(conversation_id, said_id, _draft())

    assert storage.get_messages(conversation_id) == before


def test_the_partners_line_cannot_be_redone(storage: StorageProvider) -> None:
    conversation_id, _said_id, reply_id = _start_exchange(storage)
    before = storage.get_messages(conversation_id)

    with pytest.raises(NotLatestMessageError):
        storage.replace_latest_exchange(conversation_id, reply_id, _draft())

    assert storage.get_messages(conversation_id) == before


def test_a_message_of_another_chat_cannot_be_redone(storage: StorageProvider) -> None:
    conversation_id, _said_id, _reply_id = _start_exchange(storage)
    other_id, other_said_id, _other_reply_id = _start_exchange(storage)
    before = storage.get_messages(conversation_id), storage.get_messages(other_id)

    with pytest.raises(NotLatestMessageError):
        storage.replace_latest_exchange(conversation_id, other_said_id, _draft())

    assert (storage.get_messages(conversation_id), storage.get_messages(other_id)) == before


def test_nothing_is_redone_in_an_ended_chat(storage: StorageProvider) -> None:
    conversation_id, said_id, _reply_id = _start_exchange(storage)
    storage.complete_conversation(conversation_id)
    before = storage.get_messages(conversation_id)

    with pytest.raises(ConversationEndedError):
        storage.replace_latest_exchange(conversation_id, said_id, _draft())

    assert storage.get_messages(conversation_id) == before


def test_words_saved_from_a_withdrawn_exchange_stay(storage: StorageProvider) -> None:
    conversation_id, said_id, _reply_id = _start_exchange(storage)
    storage.save_vocabulary_item("billete", "ticket", "es", "en", conversation_id)

    storage.replace_latest_exchange(conversation_id, said_id, _draft())

    [word] = storage.list_vocabulary()
    assert (word.word, word.source_conversation_id) == ("billete", conversation_id)


def test_a_reply_is_saved_after_the_message_it_answers(storage: StorageProvider) -> None:
    conversation_id = _start_conversation(storage)
    said = storage.save_message(conversation_id, "user", "Hola")

    reply = storage.save_reply_to(said.id, "¡Buenos días!")

    assert (reply.role, reply.content) == ("assistant", "¡Buenos días!")
    assert storage.get_messages(conversation_id) == [said, reply]


def test_a_reply_to_an_already_answered_message_is_thrown_away(storage: StorageProvider) -> None:
    conversation_id, said_id, _reply_id = _start_exchange(storage)
    before = storage.get_messages(conversation_id)

    assert storage.save_reply_to(said_id, "¿Cuántos?") is None
    assert storage.get_messages(conversation_id) == before


def test_a_reply_to_a_withdrawn_message_is_thrown_away(storage: StorageProvider) -> None:
    conversation_id = _start_conversation(storage)
    said_id = storage.save_message(conversation_id, "user", "Quiero un billete").id
    replaced = storage.replace_latest_exchange(conversation_id, said_id, _draft())

    assert storage.save_reply_to(said_id, "¿Cuántos?") is None
    assert storage.get_messages(conversation_id) == [replaced.message]


def test_another_chats_newer_messages_do_not_stop_a_reply(storage: StorageProvider) -> None:
    conversation_id = _start_conversation(storage)
    said = storage.save_message(conversation_id, "user", "Hola")
    _start_exchange(storage)

    assert storage.save_reply_to(said.id, "¡Buenos días!") is not None


def test_set_tts_path_answers_none_for_a_missing_message(storage: StorageProvider) -> None:
    assert storage.set_tts_path(9999, "/tmp/9999.wav") is None


# --- 012: what else a redo writes, in the same transaction (T056) ----------------------


def test_a_redo_runs_the_callers_writes_while_both_messages_exist(
    storage: StorageProvider,
) -> None:
    conversation_id, said_id, _reply_id = _start_exchange(storage)
    seen: list[list[int]] = []

    def write(new_id: int) -> None:
        present = {message.id for message in storage.get_messages(conversation_id)}
        seen.append(sorted(present & {said_id, new_id}))

    replaced = storage.replace_latest_exchange(conversation_id, said_id, _draft(), write)

    assert seen == [[said_id, replaced.message.id]]


def test_a_redo_whose_callers_write_fails_changes_nothing(storage: StorageProvider) -> None:
    conversation_id, said_id, _reply_id = _start_exchange(storage)
    before = storage.get_messages(conversation_id)

    def fail(_new_id: int) -> None:
        raise RuntimeError("the disk is full")

    with pytest.raises(RuntimeError):
        storage.replace_latest_exchange(conversation_id, said_id, _draft(), fail)

    assert storage.get_messages(conversation_id) == before


def test_an_opening_is_saved_until_the_learner_has_spoken(storage: StorageProvider) -> None:
    conversation_id = _start_conversation(storage)
    storage.save_message(_start_conversation(storage), "user", "Hola")

    opening = storage.save_opening(conversation_id, "¡Buenos días!")

    assert (opening.role, opening.content) == ("assistant", "¡Buenos días!")
    assert storage.get_messages(conversation_id) == [opening]


def test_an_opening_after_the_learner_has_spoken_is_thrown_away(storage: StorageProvider) -> None:
    conversation_id = _start_conversation(storage)
    said = storage.save_message(conversation_id, "user", "Hola")

    assert storage.save_opening(conversation_id, "¡Buenos días!") is None
    assert storage.get_messages(conversation_id) == [said]


def test_an_opening_of_a_missing_conversation_is_thrown_away(storage: StorageProvider) -> None:
    assert storage.save_opening(999, "¡Buenos días!") is None
