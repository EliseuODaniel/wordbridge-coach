"""Pedagogically useful multiword unit associated with an entry."""

from sqlalchemy import Column, ForeignKey, JSON, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.models.base import BaseModel


class LexicalChunk(BaseModel):
    __tablename__ = "lexical_chunk"
    __table_args__ = (
        UniqueConstraint("entry_id", "text", name="uq_lexical_chunk_entry_text"),
    )

    entry_id = Column(UUID(as_uuid=True), ForeignKey("lexical_entry.id"), nullable=False, index=True)
    text = Column(String(300), nullable=False)
    chunk_type = Column(String(32), nullable=False, default="collocation")
    translations_json = Column(JSON, nullable=False, default=dict)
    register = Column(String(32), nullable=False, default="neutral")
    domain = Column(String(64), nullable=True)
    content_version = Column(String(40), nullable=False, default="lexical-catalog-v1")
    quality_status = Column(String(24), nullable=False, default="needs_review")

    entry = relationship("LexicalEntry", back_populates="chunks")
