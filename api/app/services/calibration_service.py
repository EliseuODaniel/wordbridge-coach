"""Privacy-bounded calibration receipts from objective longitudinal evidence."""

from __future__ import annotations

from collections import defaultdict
from datetime import timedelta

from sqlalchemy import asc
from sqlalchemy.orm import Session

from app.models import PedagogicalObservation


CALIBRATION_REPORT_VERSION = "calibration-report-v1"
MIN_PREDICTIONS = 30
MIN_DELAYED_PAIRS = 10


def _average(values: list[float]) -> float | None:
    if not values:
        return None
    return round(sum(values) / len(values), 4)


def build_calibration_report(db: Session, *, user_id) -> dict:
    """Evaluate model calibration without retaining learner text or audio."""
    observations = (
        db.query(PedagogicalObservation)
        .filter(
            PedagogicalObservation.user_id == user_id,
            PedagogicalObservation.evidence_source.in_(("objective_answer", "local_asr", "objective_activity")),
        )
        .order_by(asc(PedagogicalObservation.created_at), asc(PedagogicalObservation.id))
        .all()
    )

    predictions: list[tuple[float, float]] = []
    independent_scores: list[float] = []
    supported_scores: list[float] = []
    by_sense: dict[object, list[PedagogicalObservation]] = defaultdict(list)
    modalities_by_sense: dict[object, set[str]] = defaultdict(set)

    for observation in observations:
        metadata = dict(observation.metadata_json or {})
        prediction = metadata.get("predicted_mastery_before")
        if isinstance(prediction, (int, float)):
            predictions.append((max(0.0, min(1.0, float(prediction))), 1.0 if observation.score >= 0.75 else 0.0))
        target = independent_scores if observation.was_independent else supported_scores
        target.append(float(observation.score))
        if observation.lexical_sense_id:
            by_sense[observation.lexical_sense_id].append(observation)
            modalities_by_sense[observation.lexical_sense_id].add(str(observation.modality))

    brier_score = _average([(prediction - outcome) ** 2 for prediction, outcome in predictions])
    delayed_outcomes: list[float] = []
    for sense_observations in by_sense.values():
        for previous, current in zip(sense_observations, sense_observations[1:]):
            if current.created_at - previous.created_at >= timedelta(hours=24):
                delayed_outcomes.append(1.0 if current.score >= 0.75 and current.was_independent else 0.0)

    cross_modal_senses = sum(1 for modalities in modalities_by_sense.values() if len(modalities) >= 2)
    enough_predictions = len(predictions) >= MIN_PREDICTIONS
    enough_delayed = len(delayed_outcomes) >= MIN_DELAYED_PAIRS
    status = "calibratable" if enough_predictions and enough_delayed else "insufficient_longitudinal_evidence"

    independent_average = _average(independent_scores)
    supported_average = _average(supported_scores)
    return {
        "report_version": CALIBRATION_REPORT_VERSION,
        "status": status,
        "objective_observation_count": len(observations),
        "prediction_count": len(predictions),
        "brier_score": brier_score,
        "delayed_pair_count": len(delayed_outcomes),
        "delayed_independent_success_rate": _average(delayed_outcomes),
        "independent_average_score": independent_average,
        "supported_average_score": supported_average,
        "support_dependence_gap": (
            round(supported_average - independent_average, 4)
            if independent_average is not None and supported_average is not None
            else None
        ),
        "cross_modal_sense_count": cross_modal_senses,
        "transfer_claim": "descriptive_overlap_only_not_causal_transfer",
        "privacy": "aggregates_only_no_learner_text_audio_or_transcript",
        "minimums": {
            "predictions": MIN_PREDICTIONS,
            "delayed_pairs": MIN_DELAYED_PAIRS,
        },
    }
