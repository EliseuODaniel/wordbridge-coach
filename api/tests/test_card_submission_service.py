"""Tests for the answer submission orchestrator."""

from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.core.time import utc_now
from app.models import Sentence
from app.models.sentence import SourceType
from app.schemas.card import AnswerRequest
from app.services import card_submission_service


def test_submit_card_answer_orchestrates_dependencies(monkeypatch):
    calls = []
    fake_card = SimpleNamespace(
        id="card-1",
        sentence=SimpleNamespace(
            word=SimpleNamespace(text="book"),
            word_id="word-1",
            text="The ___ is on the table.",
            id="sentence-1",
        )
    )
    fake_state = SimpleNamespace()
    fake_review_event = object()
    fake_response = object()
    next_review_at = utc_now()

    monkeypatch.setattr(
        card_submission_service,
        "get_validated_card_or_404",
        lambda db, card_id: fake_card,
    )
    monkeypatch.setattr(
        card_submission_service,
        "evaluate_answer_submission",
        lambda card, answer_data: {
            "correct_answer": "book",
            "sentence_full": "The book is on the table.",
            "sentence_id": "sentence-1",
            "is_correct": True,
            "normalized_correct": "book",
            "quality": 4,
        },
    )
    monkeypatch.setattr(
        card_submission_service,
        "resolve_request_user_id",
        lambda db, user_id: "user-1",
    )
    monkeypatch.setattr(
        card_submission_service,
        "get_or_create_user_card_state",
        lambda db, user_id, card_id: fake_state,
    )
    monkeypatch.setattr(
        card_submission_service,
        "calculate_sm2_submission",
        lambda user_card_state, quality: {
            "previous_easiness": 2.5,
            "previous_interval": 1,
            "sm2_result": {"next_review_at": next_review_at},
        },
    )
    monkeypatch.setattr(
        card_submission_service,
        "create_review_event",
        lambda **kwargs: fake_review_event,
    )
    monkeypatch.setattr(
        card_submission_service,
        "apply_sm2_result",
        lambda user_card_state, sm2_result, is_correct: calls.append(("apply_sm2_result", is_correct)),
    )
    monkeypatch.setattr(
        card_submission_service,
        "apply_fsrs_shadow",
        lambda *args, **kwargs: calls.append(("apply_fsrs_shadow", kwargs["quality"])) or {"version": "test"},
    )
    monkeypatch.setattr(
        card_submission_service,
        "record_card_observation",
        lambda db, **kwargs: calls.append(("record_card_observation", kwargs["was_correct"])),
    )
    monkeypatch.setattr(
        card_submission_service,
        "build_card_competency_context",
        lambda db, **kwargs: calls.append(("build_card_competency_context",)) or {"code": "test"},
    )
    monkeypatch.setattr(
        card_submission_service,
        "apply_post_answer_updates",
        lambda db, **kwargs: calls.append(("apply_post_answer_updates", kwargs["word_id"])),
    )
    monkeypatch.setattr(
        card_submission_service,
        "build_answer_response",
        lambda **kwargs: fake_response,
    )

    class FakeDb:
        def add(self, obj):
            calls.append(("add", obj))

        def commit(self):
            calls.append(("commit",))

        def rollback(self):
            calls.append(("rollback",))

    response = card_submission_service.submit_card_answer(
        FakeDb(),
        card_id="card-1",
        answer_data=AnswerRequest(answer="book", response_time_ms=1200, attempts=1, hints_used=0),
        user_id=None,
    )

    assert response is fake_response
    assert calls == [
        ("add", fake_review_event),
        ("apply_fsrs_shadow", 4),
        ("record_card_observation", True),
        ("apply_sm2_result", True),
        ("apply_post_answer_updates", "word-1"),
        ("commit",),
        ("build_card_competency_context",),
    ]


def test_submit_card_answer_rolls_back_commit_errors(monkeypatch):
    fake_card = SimpleNamespace(
        id="card-1",
        sentence=SimpleNamespace(
            word=SimpleNamespace(text="book"),
            word_id="word-1",
            text="The ___ is on the table.",
            id="sentence-1",
        )
    )
    calls = []

    monkeypatch.setattr(card_submission_service, "get_validated_card_or_404", lambda db, card_id: fake_card)
    monkeypatch.setattr(
        card_submission_service,
        "evaluate_answer_submission",
        lambda card, answer_data: {
            "correct_answer": "book",
            "sentence_full": "The book is on the table.",
            "sentence_id": "sentence-1",
            "is_correct": True,
            "normalized_correct": "book",
            "quality": 4,
        },
    )
    monkeypatch.setattr(card_submission_service, "resolve_request_user_id", lambda db, user_id: "user-1")
    monkeypatch.setattr(card_submission_service, "get_or_create_user_card_state", lambda db, user_id, card_id: SimpleNamespace())
    monkeypatch.setattr(
        card_submission_service,
        "calculate_sm2_submission",
        lambda user_card_state, quality: {
            "previous_easiness": 2.5,
            "previous_interval": 1,
            "sm2_result": {"next_review_at": utc_now()},
        },
    )
    monkeypatch.setattr(card_submission_service, "create_review_event", lambda **kwargs: object())
    monkeypatch.setattr(card_submission_service, "apply_sm2_result", lambda *args, **kwargs: None)
    monkeypatch.setattr(card_submission_service, "apply_post_answer_updates", lambda *args, **kwargs: None)
    monkeypatch.setattr(card_submission_service, "apply_fsrs_shadow", lambda *args, **kwargs: {})
    monkeypatch.setattr(card_submission_service, "record_card_observation", lambda *args, **kwargs: None)

    class FakeDb:
        def add(self, obj):
            pass

        def commit(self):
            raise RuntimeError("commit failed")

        def rollback(self):
            calls.append("rollback")

    with pytest.raises(RuntimeError, match="commit failed"):
        card_submission_service.submit_card_answer(
            FakeDb(),
            card_id="card-1",
            answer_data=AnswerRequest(answer="book", response_time_ms=1200, attempts=1, hints_used=0),
            user_id=None,
        )

    assert calls == ["rollback"]


def test_supported_success_is_not_counted_as_independent_retrieval():
    card = SimpleNamespace(
        sentence=SimpleNamespace(
            text="The ___ is here.",
            id="sentence-1",
            word=SimpleNamespace(text="book", features={}),
        )
    )
    answer = AnswerRequest(
        answer="book",
        response_time_ms=1200,
        attempts=1,
        hints_used=0,
        help_kinds=["word_audio"],
        mode="lingvist",
    )

    evaluation = card_submission_service.evaluate_answer_submission(card, answer)

    assert answer.effective_hints_used == 1
    assert evaluation["is_correct"] is True
    assert evaluation["quality"] == 2


def test_presented_sentence_variant_keeps_scheduler_card_identity(
    db_session, sample_languages, sample_words, sample_cards
):
    scheduler_card = sample_cards["en_book"]
    word = sample_words["en_book"]
    variant = Sentence(
        text="I borrowed a ___ from the library yesterday.",
        translation="Peguei um livro emprestado na biblioteca ontem.",
        word_id=word.id,
        language_id=sample_languages["en"].id,
        type="example",
        source_type=SourceType.GENERATED,
        difficulty=1,
        gap_start=13,
        gap_end=16,
        quality_status="validated",
    )
    db_session.add(variant)
    db_session.commit()

    presented = card_submission_service.resolve_presented_card(
        db_session,
        scheduler_card,
        variant.id,
    )
    evaluation = card_submission_service.evaluate_answer_submission(
        presented,
        AnswerRequest(
            answer="book",
            sentence_id=variant.id,
            response_time_ms=900,
        ),
    )

    assert presented.id == scheduler_card.id
    assert presented.sentence.id == variant.id
    assert evaluation["sentence_id"] == str(variant.id)
    assert evaluation["sentence_full"] == "I borrowed a book from the library yesterday."


def test_presented_sentence_variant_cannot_switch_the_scheduled_word(
    db_session, sample_cards
):
    with pytest.raises(HTTPException) as exc_info:
        card_submission_service.resolve_presented_card(
            db_session,
            sample_cards["en_book"],
            sample_cards["en_there"].sentence_id,
        )

    assert exc_info.value.status_code == 422
    assert "does not belong" in exc_info.value.detail["error"]
