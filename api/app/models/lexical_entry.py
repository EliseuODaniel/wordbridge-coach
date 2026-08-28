"""Canonical lexical entries, independent from exercise surface forms."""

from sqlalchemy import Boolean, Column, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.models.base import BaseModel


class LexicalEntry(BaseModel):
    __tablename__ = "lexical_entry"
    __table_args__ = (
        UniqueConstraint(
            "language_id",
            "normalized_lemma",
            "part_of_speech",
            "entry_type",
            name="uq_lexical_entry_identity",
        ),
    )

    language_id = Column(UUID(as_uuid=True), ForeignKey("language.id"), nullable=False, index=True)
    lemma = Column(String(160), nullable=False)
    normalized_lemma = Column(String(160), nullable=False, index=True)
    part_of_speech = Column(String(40), nullable=False)
    entry_type = Column(String(24), nullable=False, default="word")
    frequency_rank = Column(Integer, nullable=True, index=True)
    content_version = Column(String(40), nullable=False, default="lexical-catalog-v1")
    source_kind = Column(String(40), nullable=False, default="word_seed")
    license_name = Column(String(120), nullable=True)
    is_teachable = Column(Boolean, nullable=False, default=False, index=True)

    language = relationship("Language")
    senses = relationship("LexicalSense", back_populates="entry", cascade="all, delete-orphan")
    forms = relationship("LexicalForm", back_populates="entry", cascade="all, delete-orphan")
    chunks = relationship("LexicalChunk", back_populates="entry", cascade="all, delete-orphan")
