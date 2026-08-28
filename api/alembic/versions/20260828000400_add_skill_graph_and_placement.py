"""add skill graph and placement assessments

Revision ID: 20260828000400
Revises: 20260828000300
Create Date: 2026-08-28 00:04:00
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "20260828000400"
down_revision = "20260828000300"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("learning_skill", sa.Column("parent_code", sa.String(120), nullable=True))
    op.add_column(
        "learning_skill",
        sa.Column("sequence", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_index("ix_learning_skill_parent_code", "learning_skill", ["parent_code"])

    op.create_table(
        "skill_prerequisite",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("skill_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("prerequisite_skill_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("recommended_mastery", sa.Float(), nullable=False, server_default="0.65"),
        sa.ForeignKeyConstraint(["skill_id"], ["learning_skill.id"]),
        sa.ForeignKeyConstraint(["prerequisite_skill_id"], ["learning_skill.id"]),
        sa.UniqueConstraint("skill_id", "prerequisite_skill_id", name="uq_skill_prerequisite_edge"),
    )
    op.create_index("ix_skill_prerequisite_skill_id", "skill_prerequisite", ["skill_id"])
    op.create_index(
        "ix_skill_prerequisite_prerequisite_skill_id",
        "skill_prerequisite",
        ["prerequisite_skill_id"],
    )

    op.create_table(
        "placement_assessment",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("assessment_version", sa.String(40), nullable=False, server_default="placement-v1"),
        sa.Column("status", sa.String(24), nullable=False, server_default="completed"),
        sa.Column("self_report_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("modality_scores_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("provisional_cefr", sa.String(16), nullable=False),
        sa.Column("confidence", sa.Float(), nullable=False, server_default="0"),
        sa.Column("objective_evidence_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("evidence_basis", sa.String(80), nullable=False, server_default="self_report_only"),
        sa.Column("completed_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"]),
    )
    op.create_index("ix_placement_assessment_user_id", "placement_assessment", ["user_id"])


def downgrade() -> None:
    op.drop_table("placement_assessment")
    op.drop_table("skill_prerequisite")
    op.drop_index("ix_learning_skill_parent_code", table_name="learning_skill")
    op.drop_column("learning_skill", "sequence")
    op.drop_column("learning_skill", "parent_code")
