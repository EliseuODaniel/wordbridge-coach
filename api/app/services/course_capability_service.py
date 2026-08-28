"""Read model for course availability and honest lexical-goal coverage."""

from __future__ import annotations

from dataclasses import asdict, dataclass

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import Language, Sentence, Word, WordFrequency
from app.services.content_quality_service import DELIVERABLE_QUALITY_STATUS_VALUES


COURSE_CAPABILITIES_SCHEMA_VERSION = "course-capabilities-v1"
VOCABULARY_GOAL_RANKS = (100, 500, 1_500, 3_000, 5_000, 10_000)


@dataclass(frozen=True)
class GoalCapability:
    rank: int
    frequency_lexicon_count: int
    deliverable_word_count: int
    content_gap_count: int
    content_status: str


@dataclass(frozen=True)
class LanguageCapability:
    code: str
    name: str
    course_available: bool
    frequency_lexicon_count: int
    deliverable_word_count: int
    deliverable_sentence_count: int
    max_deliverable_rank: int | None
    goals: tuple[GoalCapability, ...]


def _content_status(*, goal_rank: int, lexicon_count: int, deliverable_count: int) -> str:
    expected_count = min(goal_rank, lexicon_count)
    if deliverable_count <= 0:
        return "unavailable"
    if lexicon_count >= goal_rank and deliverable_count >= expected_count:
        return "ready"
    return "partial"


def build_language_capability(db: Session, language: Language) -> LanguageCapability:
    """Describe what can actually be taught for one configured language."""
    language_code = str(language.code).casefold()
    active_frequency_ranks = tuple(
        int(rank)
        for (rank,) in (
            db.query(WordFrequency.rank)
            .filter(
                WordFrequency.language_code == language_code,
                WordFrequency.is_active == True,
            )
            .order_by(WordFrequency.rank)
            .all()
        )
    )
    deliverable_rows = (
        db.query(Word.id, Word.frequency_rank)
        .join(Sentence, Sentence.word_id == Word.id)
        .filter(
            Word.language_id == language.id,
            Word.frequency_rank.isnot(None),
            Sentence.quality_status.in_(DELIVERABLE_QUALITY_STATUS_VALUES),
            Sentence.text.like("%___%"),
        )
        .distinct()
        .all()
    )
    deliverable_ranks = tuple(sorted(int(rank) for _, rank in deliverable_rows))
    deliverable_sentence_count = int(
        db.query(func.count(Sentence.id))
        .filter(
            Sentence.language_id == language.id,
            Sentence.quality_status.in_(DELIVERABLE_QUALITY_STATUS_VALUES),
            Sentence.text.like("%___%"),
        )
        .scalar()
        or 0
    )

    goals = []
    for goal_rank in VOCABULARY_GOAL_RANKS:
        lexicon_count = sum(rank <= goal_rank for rank in active_frequency_ranks)
        deliverable_count = sum(rank <= goal_rank for rank in deliverable_ranks)
        goals.append(GoalCapability(
            rank=goal_rank,
            frequency_lexicon_count=lexicon_count,
            deliverable_word_count=deliverable_count,
            content_gap_count=max(0, goal_rank - deliverable_count),
            content_status=_content_status(
                goal_rank=goal_rank,
                lexicon_count=lexicon_count,
                deliverable_count=deliverable_count,
            ),
        ))

    return LanguageCapability(
        code=language_code,
        name=str(language.name),
        course_available=bool(deliverable_rows),
        frequency_lexicon_count=len(active_frequency_ranks),
        deliverable_word_count=len(deliverable_rows),
        deliverable_sentence_count=deliverable_sentence_count,
        max_deliverable_rank=max(deliverable_ranks, default=None),
        goals=tuple(goals),
    )


def list_course_capabilities(db: Session) -> dict:
    languages = (
        db.query(Language)
        .filter(Language.is_active == True)
        .order_by(Language.code)
        .all()
    )
    return {
        "schema_version": COURSE_CAPABILITIES_SCHEMA_VERSION,
        "languages": [asdict(build_language_capability(db, language)) for language in languages],
        "goal_kind": "frequency_rank_target",
        "availability_claim": "local_deliverable_content_not_language_proficiency",
    }


def get_course_language(db: Session, language_code: str) -> tuple[Language | None, LanguageCapability | None]:
    language = (
        db.query(Language)
        .filter(
            func.lower(Language.code) == language_code.strip().casefold(),
            Language.is_active == True,
        )
        .first()
    )
    if language is None:
        return None, None
    return language, build_language_capability(db, language)
