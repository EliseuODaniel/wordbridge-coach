"""Focused contracts for the shared adaptive policy and honest coverage."""

from app.models import PedagogicalObservation
from app.services.adaptive_learning_service import (
    build_activity_adaptation,
    build_curriculum_coverage,
    derive_activity_adaptation,
)


def test_activity_policy_supports_after_repeated_errors_and_stretches_only_with_evidence():
    support = derive_activity_adaptation([0.4, 0.55, 0.9])
    stretch = derive_activity_adaptation(
        [0.95, 0.9, 1.0, 0.9, 0.95],
        independent_flags=[True, True, True, True, True],
    )

    assert support["difficulty_signal"] == "support_needed"
    assert support["next_action"] == "remediate_then_repeat"
    assert stretch["difficulty_signal"] == "ready_to_push"
    assert stretch["next_action"] == "increase_challenge"


def test_activity_policy_is_scoped_per_module(db_session, test_user):
    for score in (0.3, 0.4):
        db_session.add(PedagogicalObservation(
            user_id=test_user.id,
            event_type="speech_assessed",
            mode="speaking",
            task_type="read_aloud",
            modality="speaking",
            was_correct=False,
            score=score,
            hints_used=0,
            attempts=1,
            scaffold_level="independent",
            was_independent=True,
        ))
    db_session.commit()

    speaking = build_activity_adaptation(
        db_session,
        user_id=str(test_user.id),
        activity="speaking",
    )
    practice = build_activity_adaptation(
        db_session,
        user_id=str(test_user.id),
        activity="practice",
    )

    assert speaking["difficulty_signal"] == "support_needed"
    assert practice["difficulty_signal"] == "on_target"


def test_curriculum_coverage_separates_goal_content_and_evidence(
    db_session,
    test_user,
    sample_sentences,
):
    coverage = build_curriculum_coverage(db_session, user_id=str(test_user.id))

    assert coverage["goal_rank"] == 100
    assert coverage["frequency_lexicon_count"] == 12
    assert coverage["deliverable_word_count"] == 2
    assert coverage["encountered_word_count"] == 0
    assert coverage["content_status"] == "partial"
    assert coverage["progress_claim"] == "observed_retrieval_not_language_comprehension_percentage"
