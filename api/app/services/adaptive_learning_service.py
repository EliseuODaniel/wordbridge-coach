"""Deterministic cross-mode adaptation and honest curriculum coverage.

The service deliberately separates three concepts that used to be conflated:

* a learner's frequency-rank goal;
* locally deliverable course content;
* demonstrated retrieval/retention evidence.

LLM feedback may contribute a low-stakes formative signal, but only objective
practice and local-ASR activities update competency mastery.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from sqlalchemy import and_, desc, func
from sqlalchemy.orm import Session

from app.models import (
    Card,
    Language,
    PedagogicalObservation,
    ReviewEvent,
    Sentence,
    User,
    UserCardState,
    UserFrequencyProgress,
    Word,
    WordFrequency,
)
from app.models.user_card_state import MemoryStage
from app.services.content_quality_service import DELIVERABLE_QUALITY_STATUS_VALUES


ADAPTIVE_POLICY_VERSION = "adaptive-policy-v2"
ACTIVITY_MODES = ("practice", "listening", "speaking", "chat")
_PRACTICE_MODES = ("lingvist", "spec4", "practice")


def _bounded_ratio(numerator: float, denominator: float) -> float | None:
    if denominator <= 0:
        return None
    return round(max(0.0, min(1.0, numerator / denominator)), 3)


def _normalized_modes(activity: str) -> tuple[str, ...]:
    return _PRACTICE_MODES if activity == "practice" else (activity,)


def derive_activity_adaptation(
    scores: Iterable[float],
    *,
    independent_flags: Iterable[bool] = (),
) -> dict[str, Any]:
    """Turn recent evidence into a conservative next-step policy.

    Five successful observations are required before increasing challenge. Two
    consecutive weak observations are enough to add support, because delaying
    remediation is costlier than delaying difficulty growth.
    """
    bounded_scores = [max(0.0, min(1.0, float(score))) for score in scores]
    independent = list(independent_flags)
    count = len(bounded_scores)
    success_rate = _bounded_ratio(
        sum(1 for score in bounded_scores if score >= 0.75),
        count,
    )
    average_score = _bounded_ratio(sum(bounded_scores), count)

    weak_streak = 0
    for score in bounded_scores:  # callers provide newest first
        if score >= 0.75:
            break
        weak_streak += 1

    independent_rate = _bounded_ratio(
        sum(1 for value in independent if value),
        len(independent),
    )
    if weak_streak >= 2 or (count >= 3 and (average_score or 0.0) < 0.65):
        signal = "support_needed"
        action = "remediate_then_repeat"
    elif (
        count >= 5
        and (average_score or 0.0) >= 0.88
        and (independent_rate is None or independent_rate >= 0.7)
    ):
        signal = "ready_to_push"
        action = "increase_challenge"
    else:
        signal = "on_target"
        action = "continue_balanced"

    return {
        "evidence_count": count,
        "average_score": average_score,
        "success_rate": success_rate,
        "independent_rate": independent_rate,
        "weak_streak": weak_streak,
        "difficulty_signal": signal,
        "next_action": action,
    }


def build_activity_adaptation(
    db: Session,
    *,
    user_id: str,
    activity: str,
    limit: int = 12,
) -> dict[str, Any]:
    if activity not in ACTIVITY_MODES:
        raise ValueError(f"Unsupported adaptive activity: {activity}")

    observations = (
        db.query(PedagogicalObservation)
        .filter(
            PedagogicalObservation.user_id == user_id,
            PedagogicalObservation.mode.in_(_normalized_modes(activity)),
        )
        .order_by(desc(PedagogicalObservation.created_at))
        .limit(limit)
        .all()
    )
    adaptation = derive_activity_adaptation(
        [float(item.score) for item in observations],
        independent_flags=[bool(item.was_independent) for item in observations],
    )
    adaptation["activity"] = activity
    return adaptation


def _resolve_user_language(db: Session, user: User) -> str:
    language = db.query(Language).filter(Language.id == user.target_language_id).first()
    return str(getattr(language, "code", "en") or "en").casefold()


def build_curriculum_coverage(db: Session, *, user_id: str) -> dict[str, Any]:
    """Report frequency curriculum coverage without implying comprehension."""
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise ValueError("User not found")

    language_code = _resolve_user_language(db, user)
    goal_rank = max(1, int(user.word_goal_rank or 1000))
    frequency_filter = and_(
        WordFrequency.language_code == language_code,
        WordFrequency.is_active == True,
        WordFrequency.rank <= goal_rank,
    )
    frequency_lexicon_count = int(
        db.query(func.count(WordFrequency.id)).filter(frequency_filter).scalar() or 0
    )

    deliverable_word_count = int(
        db.query(func.count(func.distinct(Word.id)))
        .join(
            WordFrequency,
            and_(
                func.lower(Word.lemma) == func.lower(WordFrequency.word),
                WordFrequency.language_code == language_code,
            ),
        )
        .join(Sentence, Sentence.word_id == Word.id)
        .filter(
            WordFrequency.is_active == True,
            WordFrequency.rank <= goal_rank,
            Sentence.quality_status.in_(DELIVERABLE_QUALITY_STATUS_VALUES),
            Sentence.text.like("%___%"),
        )
        .scalar()
        or 0
    )

    evidence_base = (
        db.query(func.count(func.distinct(Sentence.word_id)))
        .select_from(ReviewEvent)
        .join(Sentence, Sentence.id == ReviewEvent.sentence_id)
        .join(Word, Word.id == Sentence.word_id)
        .join(
            WordFrequency,
            and_(
                func.lower(Word.lemma) == func.lower(WordFrequency.word),
                WordFrequency.language_code == language_code,
            ),
        )
        .filter(
            ReviewEvent.user_id == user_id,
            WordFrequency.rank <= goal_rank,
        )
    )
    encountered_word_count = int(evidence_base.scalar() or 0)
    independent_word_count = int(
        evidence_base.filter(
            ReviewEvent.was_correct == True,
            ReviewEvent.hints_used == 0,
            ReviewEvent.attempts == 1,
        ).scalar()
        or 0
    )

    retained_word_count = int(
        db.query(func.count(func.distinct(Sentence.word_id)))
        .select_from(UserCardState)
        .join(Card, Card.id == UserCardState.card_id)
        .join(Sentence, Sentence.id == Card.sentence_id)
        .join(Word, Word.id == Sentence.word_id)
        .join(
            WordFrequency,
            and_(
                func.lower(Word.lemma) == func.lower(WordFrequency.word),
                WordFrequency.language_code == language_code,
            ),
        )
        .filter(
            UserCardState.user_id == user_id,
            UserCardState.status.in_([MemoryStage.REVIEW, MemoryStage.MATURE]),
            WordFrequency.rank <= goal_rank,
        )
        .scalar()
        or 0
    )
    mature_word_count = int(
        db.query(func.count(func.distinct(Sentence.word_id)))
        .select_from(UserCardState)
        .join(Card, Card.id == UserCardState.card_id)
        .join(Sentence, Sentence.id == Card.sentence_id)
        .join(Word, Word.id == Sentence.word_id)
        .join(
            WordFrequency,
            and_(
                func.lower(Word.lemma) == func.lower(WordFrequency.word),
                WordFrequency.language_code == language_code,
            ),
        )
        .filter(
            UserCardState.user_id == user_id,
            UserCardState.status == MemoryStage.MATURE,
            WordFrequency.rank <= goal_rank,
        )
        .scalar()
        or 0
    )
    progress = db.query(UserFrequencyProgress).filter(
        UserFrequencyProgress.user_id == user_id,
    ).first()

    if deliverable_word_count >= goal_rank:
        content_status = "ready"
    elif deliverable_word_count > 0:
        content_status = "partial"
    else:
        content_status = "unavailable"

    return {
        "language_code": language_code,
        "goal_rank": goal_rank,
        "frequency_lexicon_count": frequency_lexicon_count,
        "deliverable_word_count": deliverable_word_count,
        "encountered_word_count": encountered_word_count,
        "independently_recalled_word_count": independent_word_count,
        "retained_word_count": retained_word_count,
        "mature_word_count": mature_word_count,
        "current_window_end_rank": int(getattr(progress, "current_window_end_rank", min(100, goal_rank))),
        "content_status": content_status,
        "content_gap_count": max(0, goal_rank - deliverable_word_count),
        "goal_kind": "frequency_rank_target",
        "progress_claim": "observed_retrieval_not_language_comprehension_percentage",
    }


def build_adaptive_learning_plan(db: Session, *, user_id: str) -> dict[str, Any]:
    """Build the shared read model consumed by Practice, Speaking, and Chat."""
    activities = {
        activity: build_activity_adaptation(db, user_id=user_id, activity=activity)
        for activity in ACTIVITY_MODES
    }
    return {
        "policy_version": ADAPTIVE_POLICY_VERSION,
        "curriculum": build_curriculum_coverage(db, user_id=user_id),
        "activities": activities,
    }
