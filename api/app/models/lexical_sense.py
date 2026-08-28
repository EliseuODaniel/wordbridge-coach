"""A teachable meaning attached to a canonical lexical entry."""

from sqlalchemy import Boolean, Column, ForeignKey, JSON, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.models.base import BaseModel


class LexicalSense(BaseModel):
    __tablename__ = "lexical_sense"
    __table_args__ = (
        UniqueConstraint("entry_id", "sense_key", name="uq_lexical_sense_key"),
    )

    entry_id = Column(UUID(as_uuid=True), ForeignKey("lexical_entry.id"), nullable=False, index=True)
    sense_key = Column(String(80), nullable=False, default="01")
    definition = Column(String(1000), nullable=True)
    translations_json = Column(JSON, nullable=False, default=dict)
    register = Column(String(32), nullable=False, default="neutral")
    domain = Column(String(64), nullable=True)
    content_version = Column(String(40), nullable=False, default="lexical-catalog-v1")
    quality_status = Column(String(24), nullable=False, default="needs_review")
    is_teachable = Column(Boolean, nullable=False, default=False, index=True)

    entry = relationship("LexicalEntry", back_populates="senses")
    words = relationship("Word", back_populates="lexical_sense")
