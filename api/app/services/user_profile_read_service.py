"""Bounded-query read model for the local profile picker."""

from __future__ import annotations

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session, joinedload

from app.core.time import utc_now
from app.models import Card, ReviewEvent, Sentence, User, UserCardState, Word
from app.models.user_card_state import MemoryStage
from app.services.placement_service import latest_placements_by_user


def serialize_user(user: User) -> dict:
    target_language = (
        user.target_language_obj.code
        if user.target_language_obj and user.target_language_obj.code
        else "en"
    )
    return {
        "id": str(user.id),
        "username": user.username,
        "language_preference": user.language_preference,
        "target_language": target_language,
        "word_goal_rank": user.word_goal_rank,
        "mode": user.mode,
        "created_at": user.created_at.isoformat(),
    }


def list_profile_summaries(db: Session) -> list[dict]:
    """Return all profile cards with a fixed number of SQL statements."""
    users = list(db.scalars(
        select(User)
        .options(joinedload(User.target_language_obj))
        .order_by(User.created_at.desc(), User.id.desc())
    ).unique())
    if not users:
        return []

    user_ids = [user.id for user in users]
    mature_counts = dict(db.execute(
        select(UserCardState.user_id, func.count(UserCardState.id))
        .join(Card, Card.id == UserCardState.card_id)
        .join(Sentence, Sentence.id == Card.sentence_id)
        .join(Word, Word.id == Sentence.word_id)
        .join(User, User.id == UserCardState.user_id)
        .where(
            UserCardState.user_id.in_(user_ids),
            UserCardState.status == MemoryStage.MATURE,
            Card.is_active.is_(True),
            Word.language_id == User.target_language_id,
        )
        .group_by(UserCardState.user_id)
    ).all())

    today_start = utc_now().replace(hour=0, minute=0, second=0, microsecond=0)
    review_rows = db.execute(
        select(
            ReviewEvent.user_id,
            func.count(ReviewEvent.id),
            func.sum(case((ReviewEvent.was_correct.is_(True), 1), else_=0)),
        )
        .where(
            ReviewEvent.user_id.in_(user_ids),
            ReviewEvent.created_at >= today_start,
        )
        .group_by(ReviewEvent.user_id)
    ).all()
    review_stats = {
        user_id: (int(total), int(correct or 0))
        for user_id, total, correct in review_rows
    }
    placements = latest_placements_by_user(db, user_ids=user_ids)

    summaries: list[dict] = []
    for user in users:
        reviews_today, correct_today = review_stats.get(user.id, (0, 0))
        summaries.append({
            **serialize_user(user),
            "stats": {
                "mastered_words": int(mature_counts.get(user.id, 0)),
                "accuracy": round((correct_today / reviews_today) * 100) if reviews_today else 0,
            },
            "placement": placements.get(user.id),
        })
    return summaries
