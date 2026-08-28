"""Calibration reports remain evidence-bounded and privacy-safe."""

from datetime import timedelta

from app.core.time import utc_now
from app.models import PedagogicalObservation
from app.services.calibration_service import build_calibration_report


def _observation(user_id, *, created_at, score, independent, prediction, sense_id=None, modality="reading_writing"):
    return PedagogicalObservation(
        user_id=user_id,
        lexical_sense_id=sense_id,
        event_type="answer_submitted",
        event_schema_version="pedagogy-event-v2",
        evidence_source="objective_answer",
        mode="practice",
        task_type="gap_recall",
        modality=modality,
        score=score,
        was_correct=score >= 0.75,
        hints_used=0 if independent else 2,
        attempts=1,
        scaffold_level="independent" if independent else "guided",
        was_independent=independent,
        policy_version="pedagogy-policy-v1",
        model_version="beta-evidence-v1",
        metadata_json={"predicted_mastery_before": prediction},
        created_at=created_at,
        updated_at=created_at,
    )


def test_calibration_reports_metrics_but_refuses_premature_calibrated_status(
    db_session,
    test_user,
    sample_words,
    sample_sentences,
):
    from app.services.lexical_catalog_service import synchronize_lexical_catalog

    synchronize_lexical_catalog(db_session)
    sense_id = sample_words["en_book"].lexical_sense_id
    now = utc_now()
    db_session.add_all([
        _observation(
            test_user.id,
            created_at=now - timedelta(days=2),
            score=1.0,
            independent=True,
            prediction=0.7,
            sense_id=sense_id,
        ),
        _observation(
            test_user.id,
            created_at=now,
            score=0.4,
            independent=False,
            prediction=0.8,
            sense_id=sense_id,
            modality="speaking",
        ),
    ])
    db_session.commit()

    report = build_calibration_report(db_session, user_id=test_user.id)

    assert report["status"] == "insufficient_longitudinal_evidence"
    assert report["prediction_count"] == 2
    assert report["brier_score"] == 0.365
    assert report["delayed_pair_count"] == 1
    assert report["cross_modal_sense_count"] == 1
    assert report["transfer_claim"] == "descriptive_overlap_only_not_causal_transfer"
    assert "text" in report["privacy"]
