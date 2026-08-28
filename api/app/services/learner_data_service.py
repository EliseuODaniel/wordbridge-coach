"""Explicit lifecycle policy for local learner-owned data."""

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
    UserWordStats,
)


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
