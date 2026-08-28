"""Per-sense evidence kept separate across receptive and productive modalities."""

from sqlalchemy import Column, DateTime, Float, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID

from app.models.base import BaseModel


class UserLexicalState(BaseModel):
    __tablename__ = "user_lexical_state"
    __table_args__ = (
        UniqueConstraint("user_id", "lexical_sense_id", name="uq_user_lexical_state"),
    )

    user_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=False, index=True)
    lexical_sense_id = Column(UUID(as_uuid=True), ForeignKey("lexical_sense.id"), nullable=False, index=True)
    receptive_mastery = Column(Float, nullable=False, default=0.5)
    receptive_evidence_count = Column(Integer, nullable=False, default=0)
    productive_mastery = Column(Float, nullable=False, default=0.5)
    productive_evidence_count = Column(Integer, nullable=False, default=0)
    listening_mastery = Column(Float, nullable=False, default=0.5)
    listening_evidence_count = Column(Integer, nullable=False, default=0)
    speaking_mastery = Column(Float, nullable=False, default=0.5)
    speaking_evidence_count = Column(Integer, nullable=False, default=0)
    last_observed_at = Column(DateTime, nullable=True)
    model_version = Column(String(40), nullable=False, default="lexical-evidence-v1")
