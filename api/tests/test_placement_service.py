"""Placement remains provisional and reports its evidence basis."""

from app.models import PedagogicalObservation
from app.services.placement_service import create_placement, latest_placement


SELF_REPORT = {"reading": 3, "listening": 2, "writing": 3, "speaking": 2}


def test_self_report_only_placement_has_low_confidence(db_session, test_user):
    payload = create_placement(
        db_session,
        user_id=test_user.id,
        self_report=SELF_REPORT,
    )

    assert payload["provisional_cefr"] == "A1"
    assert payload["confidence"] == 0.25
    assert payload["evidence_basis"] == "self_report_only"
    assert payload["objective_evidence_count"] == 0
    assert payload["certification_claim"] is False
    assert latest_placement(db_session, user_id=test_user.id)["id"] == payload["id"]


def test_objective_evidence_is_blended_without_faking_missing_modalities(db_session, test_user):
    db_session.add(PedagogicalObservation(
        user_id=test_user.id,
        event_type="answer_submitted",
        event_schema_version="pedagogy-event-v2",
        evidence_source="objective_answer",
        mode="practice",
        task_type="gap_recall",
        modality="reading_writing",
        score=1.0,
        hints_used=0,
        attempts=1,
        scaffold_level="independent",
        was_independent=True,
        policy_version="pedagogy-policy-v1",
        model_version="beta-evidence-v1",
        metadata_json={},
    ))
    db_session.commit()

    payload = create_placement(
        db_session,
        user_id=test_user.id,
        self_report=SELF_REPORT,
    )

    assert payload["objective_evidence_count"] == 1
    assert payload["evidence_basis"] == "blended_self_report_and_objective_evidence"
    assert payload["modality_scores"]["writing"] > payload["modality_scores"]["reading"]
    assert payload["modality_scores"]["listening"] == 0.3
