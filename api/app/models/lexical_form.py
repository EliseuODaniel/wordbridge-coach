"""Written or spoken realization of a lexical entry."""

from sqlalchemy import Column, ForeignKey, JSON, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.models.base import BaseModel


class LexicalForm(BaseModel):
    __tablename__ = "lexical_form"
    __table_args__ = (
        UniqueConstraint("entry_id", "written_form", name="uq_lexical_form_entry_value"),
    )

    entry_id = Column(UUID(as_uuid=True), ForeignKey("lexical_entry.id"), nullable=False, index=True)
    written_form = Column(String(200), nullable=False)
    form_type = Column(String(32), nullable=False, default="other")
    pronunciation = Column(String(200), nullable=True)
    features_json = Column(JSON, nullable=False, default=dict)

    entry = relationship("LexicalEntry", back_populates="forms")
