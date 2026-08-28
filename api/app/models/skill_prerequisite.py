"""Directed prerequisite edges between instructional skills."""

from sqlalchemy import Column, Float, ForeignKey, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID

from app.models.base import BaseModel


class SkillPrerequisite(BaseModel):
    __tablename__ = "skill_prerequisite"
    __table_args__ = (
        UniqueConstraint(
            "skill_id",
            "prerequisite_skill_id",
            name="uq_skill_prerequisite_edge",
        ),
    )

    skill_id = Column(UUID(as_uuid=True), ForeignKey("learning_skill.id"), nullable=False, index=True)
    prerequisite_skill_id = Column(
        UUID(as_uuid=True),
        ForeignKey("learning_skill.id"),
        nullable=False,
        index=True,
    )
    recommended_mastery = Column(Float, nullable=False, default=0.65)
