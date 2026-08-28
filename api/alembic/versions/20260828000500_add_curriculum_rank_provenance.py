"""add curriculum rank provenance

Revision ID: 20260828000500
Revises: 20260828000400
Create Date: 2026-08-28 00:05:00
"""

from alembic import op
import sqlalchemy as sa


revision = "20260828000500"
down_revision = "20260828000400"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "word_frequencies",
        sa.Column("rank_source", sa.String(40), nullable=False, server_default="opensubtitles2016"),
    )
    op.add_column(
        "word_frequencies",
        sa.Column("rank_source_version", sa.String(40), nullable=False, server_default="legacy-v1"),
    )
    op.add_column("word_frequencies", sa.Column("license_name", sa.String(120), nullable=True))
    op.execute(
        "UPDATE word_frequencies SET license_name = "
        "'MIT (FrequencyWords) + OpenSubtitles attribution' "
        "WHERE language_code = 'en'"
    )


def downgrade() -> None:
    op.drop_column("word_frequencies", "license_name")
    op.drop_column("word_frequencies", "rank_source_version")
    op.drop_column("word_frequencies", "rank_source")
