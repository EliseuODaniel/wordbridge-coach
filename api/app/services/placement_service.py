"""Honest initial placement derived from self-report and objective local evidence."""

from __future__ import annotations

from collections import defaultdict

from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.core.time import utc_now
from app.models import PedagogicalObservation, PlacementAssessment, User


PLACEMENT_VERSION = "placement-v1"
MODALITIES = ("reading", "listening", "writing", "speaking")
_LEVEL_THRESHOLDS = (
    (0.84, "B2"),
    (0.70, "B1"),
    (0.50, "A2"),
    (0.0, "A1"),
)


def _self_report_score(value: int) -> float:
    return round(0.1 + ((max(1, min(5, value)) - 1) * 0.2), 3)


def _evidence_modality(observation: PedagogicalObservation) -> str | None:
    modality = str(observation.modality or "").casefold()
    task_type = str(observation.task_type or "").casefold()
    if modality == "speaking":
        return "speaking"
    if modality == "listening" or "listening" in task_type:
        return "listening"
    if modality in {"writing", "reading_writing"}:
        return "writing"
    if modality in {"reading", "reception"}:
        return "reading"
    return None


def _serialize(assessment: PlacementAssessment) -> dict:
    return {
        "id": str(assessment.id),
        "user_id": str(assessment.user_id),
        "assessment_version": assessment.assessment_version,
        "status": assessment.status,
        "self_report": dict(assessment.self_report_json or {}),
        "modality_scores": dict(assessment.modality_scores_json or {}),
        "provisional_cefr": assessment.provisional_cefr,
        "confidence": float(assessment.confidence),
        "objective_evidence_count": int(assessment.objective_evidence_count),
        "evidence_basis": assessment.evidence_basis,
        "certification_claim": False,
        "completed_at": assessment.completed_at,
    }


def latest_placement(db: Session, *, user_id) -> dict | None:
    assessment = (
        db.query(PlacementAssessment)
        .filter(PlacementAssessment.user_id == user_id)
        .order_by(desc(PlacementAssessment.completed_at))
        .first()
    )
    return _serialize(assessment) if assessment else None


def latest_placements_by_user(db: Session, *, user_ids: list) -> dict:
    """Load one latest placement per user in one SQL statement."""
    if not user_ids:
        return {}
    ranked = (
        select(
            PlacementAssessment.id.label("assessment_id"),
            func.row_number().over(
                partition_by=PlacementAssessment.user_id,
                order_by=(
                    PlacementAssessment.completed_at.desc(),
                    PlacementAssessment.id.desc(),
                ),
            ).label("placement_rank"),
        )
        .where(PlacementAssessment.user_id.in_(user_ids))
        .subquery()
    )
    assessments = db.scalars(
        select(PlacementAssessment)
        .join(ranked, PlacementAssessment.id == ranked.c.assessment_id)
        .where(ranked.c.placement_rank == 1)
    ).all()
    return {
        assessment.user_id: _serialize(assessment)
        for assessment in assessments
    }


def create_placement(db: Session, *, user_id, self_report: dict[str, int]) -> dict:
    """Persist a provisional band without turning self-report into mastery evidence."""
    if db.query(User).filter(User.id == user_id).first() is None:
        raise ValueError("User not found")

    observations = (
        db.query(PedagogicalObservation)
        .filter(
            PedagogicalObservation.user_id == user_id,
            PedagogicalObservation.evidence_source.in_(("objective_answer", "local_asr", "objective_activity")),
        )
        .order_by(desc(PedagogicalObservation.created_at))
        .limit(60)
        .all()
    )
    objective_scores: dict[str, list[float]] = defaultdict(list)
    for observation in observations:
        modality = _evidence_modality(observation)
        if modality:
            objective_scores[modality].append(max(0.0, min(1.0, float(observation.score))))

    modality_scores: dict[str, float] = {}
    modalities_with_evidence = 0
    for modality in MODALITIES:
        reported = _self_report_score(int(self_report[modality]))
        evidence = objective_scores[modality]
        if evidence:
            modalities_with_evidence += 1
            objective = sum(evidence) / len(evidence)
            modality_scores[modality] = round((0.3 * reported) + (0.7 * objective), 3)
        else:
            modality_scores[modality] = reported

    overall = sum(modality_scores.values()) / len(MODALITIES)
    provisional_cefr = next(level for threshold, level in _LEVEL_THRESHOLDS if overall >= threshold)
    objective_count = sum(len(values) for values in objective_scores.values())
    if objective_count:
        confidence = min(0.85, 0.35 + (0.08 * modalities_with_evidence) + (0.015 * min(objective_count, 20)))
        basis = "blended_self_report_and_objective_evidence"
    else:
        confidence = 0.25
        basis = "self_report_only"

    assessment = PlacementAssessment(
        user_id=user_id,
        assessment_version=PLACEMENT_VERSION,
        status="completed",
        self_report_json={modality: int(self_report[modality]) for modality in MODALITIES},
        modality_scores_json=modality_scores,
        provisional_cefr=provisional_cefr,
        confidence=round(confidence, 3),
        objective_evidence_count=objective_count,
        evidence_basis=basis,
        completed_at=utc_now(),
    )
    db.add(assessment)
    db.commit()
    db.refresh(assessment)
    return _serialize(assessment)
