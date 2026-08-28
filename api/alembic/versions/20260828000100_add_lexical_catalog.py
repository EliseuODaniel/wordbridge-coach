"""add lexical catalog and modality-specific learner state

Revision ID: 20260828000100
Revises: 20260814000200
Create Date: 2026-08-28 00:01:00
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "20260828000100"
down_revision = "20260814000200"
branch_labels = None
depends_on = None


def _base_columns() -> tuple[sa.Column, sa.Column, sa.Column]:
    return (
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )


def upgrade() -> None:
    op.create_table(
        "lexical_entry",
        *_base_columns(),
        sa.Column("language_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("lemma", sa.String(160), nullable=False),
        sa.Column("normalized_lemma", sa.String(160), nullable=False),
        sa.Column("part_of_speech", sa.String(40), nullable=False),
        sa.Column("entry_type", sa.String(24), nullable=False, server_default="word"),
        sa.Column("frequency_rank", sa.Integer(), nullable=True),
        sa.Column("content_version", sa.String(40), nullable=False, server_default="lexical-catalog-v1"),
        sa.Column("source_kind", sa.String(40), nullable=False, server_default="word_seed"),
        sa.Column("license_name", sa.String(120), nullable=True),
        sa.Column("is_teachable", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.ForeignKeyConstraint(["language_id"], ["language.id"]),
        sa.UniqueConstraint("language_id", "normalized_lemma", "part_of_speech", "entry_type", name="uq_lexical_entry_identity"),
    )
    op.create_index("ix_lexical_entry_language_id", "lexical_entry", ["language_id"])
    op.create_index("ix_lexical_entry_normalized_lemma", "lexical_entry", ["normalized_lemma"])
    op.create_index("ix_lexical_entry_frequency_rank", "lexical_entry", ["frequency_rank"])
    op.create_index("ix_lexical_entry_is_teachable", "lexical_entry", ["is_teachable"])

    op.create_table(
        "lexical_sense",
        *_base_columns(),
        sa.Column("entry_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("sense_key", sa.String(80), nullable=False, server_default="01"),
        sa.Column("definition", sa.String(1000), nullable=True),
        sa.Column("translations_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("register", sa.String(32), nullable=False, server_default="neutral"),
        sa.Column("domain", sa.String(64), nullable=True),
        sa.Column("content_version", sa.String(40), nullable=False, server_default="lexical-catalog-v1"),
        sa.Column("quality_status", sa.String(24), nullable=False, server_default="needs_review"),
        sa.Column("is_teachable", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.ForeignKeyConstraint(["entry_id"], ["lexical_entry.id"]),
        sa.UniqueConstraint("entry_id", "sense_key", name="uq_lexical_sense_key"),
    )
    op.create_index("ix_lexical_sense_entry_id", "lexical_sense", ["entry_id"])
    op.create_index("ix_lexical_sense_is_teachable", "lexical_sense", ["is_teachable"])

    op.create_table(
        "lexical_form",
        *_base_columns(),
        sa.Column("entry_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("written_form", sa.String(200), nullable=False),
        sa.Column("form_type", sa.String(32), nullable=False, server_default="other"),
        sa.Column("pronunciation", sa.String(200), nullable=True),
        sa.Column("features_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.ForeignKeyConstraint(["entry_id"], ["lexical_entry.id"]),
        sa.UniqueConstraint("entry_id", "written_form", name="uq_lexical_form_entry_value"),
    )
    op.create_index("ix_lexical_form_entry_id", "lexical_form", ["entry_id"])

    op.create_table(
        "lexical_chunk",
        *_base_columns(),
        sa.Column("entry_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("text", sa.String(300), nullable=False),
        sa.Column("chunk_type", sa.String(32), nullable=False, server_default="collocation"),
        sa.Column("translations_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("register", sa.String(32), nullable=False, server_default="neutral"),
        sa.Column("domain", sa.String(64), nullable=True),
        sa.Column("content_version", sa.String(40), nullable=False, server_default="lexical-catalog-v1"),
        sa.Column("quality_status", sa.String(24), nullable=False, server_default="needs_review"),
        sa.ForeignKeyConstraint(["entry_id"], ["lexical_entry.id"]),
        sa.UniqueConstraint("entry_id", "text", name="uq_lexical_chunk_entry_text"),
    )
    op.create_index("ix_lexical_chunk_entry_id", "lexical_chunk", ["entry_id"])

    op.add_column("word", sa.Column("lexical_sense_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.create_foreign_key("fk_word_lexical_sense", "word", "lexical_sense", ["lexical_sense_id"], ["id"])
    op.create_index("ix_word_lexical_sense_id", "word", ["lexical_sense_id"])

    op.create_table(
        "user_lexical_state",
        *_base_columns(),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("lexical_sense_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("receptive_mastery", sa.Float(), nullable=False, server_default="0.5"),
        sa.Column("receptive_evidence_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("productive_mastery", sa.Float(), nullable=False, server_default="0.5"),
        sa.Column("productive_evidence_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("listening_mastery", sa.Float(), nullable=False, server_default="0.5"),
        sa.Column("listening_evidence_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("speaking_mastery", sa.Float(), nullable=False, server_default="0.5"),
        sa.Column("speaking_evidence_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_observed_at", sa.DateTime(), nullable=True),
        sa.Column("model_version", sa.String(40), nullable=False, server_default="lexical-evidence-v1"),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"]),
        sa.ForeignKeyConstraint(["lexical_sense_id"], ["lexical_sense.id"]),
        sa.UniqueConstraint("user_id", "lexical_sense_id", name="uq_user_lexical_state"),
    )
    op.create_index("ix_user_lexical_state_user_id", "user_lexical_state", ["user_id"])
    op.create_index("ix_user_lexical_state_lexical_sense_id", "user_lexical_state", ["lexical_sense_id"])


def downgrade() -> None:
    op.drop_table("user_lexical_state")
    op.drop_index("ix_word_lexical_sense_id", table_name="word")
    op.drop_constraint("fk_word_lexical_sense", "word", type_="foreignkey")
    op.drop_column("word", "lexical_sense_id")
    op.drop_table("lexical_chunk")
    op.drop_table("lexical_form")
    op.drop_table("lexical_sense")
    op.drop_table("lexical_entry")
