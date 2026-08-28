"""Versioned, non-certifying initial placement snapshots."""

from sqlalchemy import Column, DateTime, Float, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.models.base import BaseModel


class PlacementAssessment(BaseModel):
    __tablename__ = "placement_assessment"

    user_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=False, index=True)
    assessment_version = Column(String(40), nullable=False, default="placement-v1")
    status = Column(String(24), nullable=False, default="completed")
    self_report_json = Column(JSONB, nullable=False, default=dict)
    modality_scores_json = Column(JSONB, nullable=False, default=dict)
    provisional_cefr = Column(String(16), nullable=False)
    confidence = Column(Float, nullable=False, default=0.0)
    objective_evidence_count = Column(Integer, nullable=False, default=0)
    evidence_basis = Column(String(80), nullable=False, default="self_report_only")
    completed_at = Column(DateTime, nullable=False)
