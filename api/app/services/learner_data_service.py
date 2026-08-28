"""Explicit lifecycle and portability policy for local learner-owned data."""

from __future__ import annotations

from datetime import date, datetime
from enum import Enum
from uuid import UUID

from sqlalchemy.orm import Session

from app.models import (
    ChatConversation,
    ChatLessonHistory,
    ChatMessage,
    LearnerSkillState,
    MemoryStage,
    PedagogicalObservation,
    PlacementAssessment,
    ReviewEvent,
    UserCardState,
    UserDailyStats,
    UserFrequencyProgress,
    UserLLMPreferences,
    UserLexicalState,
    UserSessionStats,
    UserThemeStats,
    User,
    UserWordStats,
)


LEARNER_EXPORT_VERSION = "wordbridge-learner-export-v1"


def _json_safe_value(value):
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, (UUID, date, datetime)):
        return value.isoformat() if not isinstance(value, UUID) else str(value)
    return value


def _serialize_row(row, *, excluded_fields: frozenset[str] = frozenset()) -> dict:
    """Serialize mapped columns only; relationships and implicit secrets stay out."""
    return {
        column.name: _json_safe_value(getattr(row, column.name))
        for column in row.__table__.columns
        if column.name not in excluded_fields
    }


def export_learner_owned_data(db: Session, *, user: User, exported_at: datetime) -> dict:
    """Build a stable, learner-scoped JSON export without credential material."""
    conversation_ids = db.query(ChatConversation.id).filter(
        ChatConversation.user_id == user.id,
    )
    direct_models = (
        ("pedagogical_observations", PedagogicalObservation),
        ("placement_assessments", PlacementAssessment),
        ("learner_skill_states", LearnerSkillState),
        ("lexical_states", UserLexicalState),
        ("frequency_progress", UserFrequencyProgress),
        ("daily_stats", UserDailyStats),
        ("session_stats", UserSessionStats),
        ("theme_stats", UserThemeStats),
        ("card_states", UserCardState),
        ("word_stats", UserWordStats),
        ("review_events", ReviewEvent),
        ("llm_preferences", UserLLMPreferences),
        ("chat_conversations", ChatConversation),
    )
    datasets = {
        label: [
            _serialize_row(row)
            for row in db.query(model)
            .filter(model.user_id == user.id)
            .order_by(model.created_at.asc(), model.id.asc())
            .all()
        ]
        for label, model in direct_models
    }
    datasets["chat_messages"] = [
        _serialize_row(row)
        for row in db.query(ChatMessage)
        .filter(ChatMessage.conversation_id.in_(conversation_ids))
        .order_by(ChatMessage.created_at.asc(), ChatMessage.id.asc())
        .all()
    ]
    datasets["chat_lesson_history"] = [
        _serialize_row(row)
        for row in db.query(ChatLessonHistory)
        .filter(ChatLessonHistory.conversation_id.in_(conversation_ids))
        .order_by(ChatLessonHistory.created_at.asc(), ChatLessonHistory.id.asc())
        .all()
    ]

    return {
        "export_version": LEARNER_EXPORT_VERSION,
        "exported_at": exported_at.isoformat(),
        "profile": _serialize_row(user, excluded_fields=frozenset({"password_hash"})),
        "datasets": datasets,
        "record_counts": {label: len(rows) for label, rows in datasets.items()},
        "excluded_fields": ["password_hash"],
    }


def user_has_learning_history(db: Session, *, user_id) -> bool:
    """Ignore untouched NEW cards but detect any meaningful learner evidence."""
    evidence_queries = (
        db.query(ReviewEvent.id).filter(ReviewEvent.user_id == user_id),
        db.query(PedagogicalObservation.id).filter(PedagogicalObservation.user_id == user_id),
        db.query(ChatConversation.id).filter(ChatConversation.user_id == user_id),
        db.query(PlacementAssessment.id).filter(PlacementAssessment.user_id == user_id),
        db.query(UserCardState.id).filter(
            UserCardState.user_id == user_id,
            UserCardState.status != MemoryStage.NEW,
        ),
    )
    return any(query.first() is not None for query in evidence_queries)


def delete_learner_owned_data(
    db: Session,
    *,
    user_id,
    include_model_preferences: bool,
) -> dict[str, int]:
    """Delete every language-bound row in foreign-key-safe order."""
    conversation_ids = db.query(ChatConversation.id).filter(
        ChatConversation.user_id == user_id,
    )
    deleted = {
        "chat_messages": db.query(ChatMessage).filter(
            ChatMessage.conversation_id.in_(conversation_ids),
        ).delete(synchronize_session=False),
        "chat_lesson_history": db.query(ChatLessonHistory).filter(
            ChatLessonHistory.conversation_id.in_(conversation_ids),
        ).delete(synchronize_session=False),
        "chat_conversations": db.query(ChatConversation).filter(
            ChatConversation.user_id == user_id,
        ).delete(synchronize_session=False),
    }
    owned_models = (
        ("pedagogical_observations", PedagogicalObservation),
        ("placement_assessments", PlacementAssessment),
        ("learner_skill_states", LearnerSkillState),
        ("lexical_states", UserLexicalState),
        ("frequency_progress", UserFrequencyProgress),
        ("daily_stats", UserDailyStats),
        ("session_stats", UserSessionStats),
        ("theme_stats", UserThemeStats),
        ("card_states", UserCardState),
        ("word_stats", UserWordStats),
        ("review_events", ReviewEvent),
    )
    deleted.update({
        label: db.query(model).filter(model.user_id == user_id).delete(
            synchronize_session=False,
        )
        for label, model in owned_models
    })
    if include_model_preferences:
        deleted["llm_preferences"] = db.query(UserLLMPreferences).filter(
            UserLLMPreferences.user_id == user_id,
        ).delete(synchronize_session=False)
    return deleted
