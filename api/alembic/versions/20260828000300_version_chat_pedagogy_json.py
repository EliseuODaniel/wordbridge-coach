"""version persisted Chat pedagogy JSON

Revision ID: 20260828000300
Revises: 20260828000200
Create Date: 2026-08-28 00:03:00
"""

from alembic import op


revision = "20260828000300"
down_revision = "20260828000200"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "UPDATE chat_conversations SET student_profile_json = "
        "COALESCE(student_profile_json, '{}'::jsonb) || "
        "'{\"schema_version\": \"student-profile-v2\"}'::jsonb"
    )
    op.execute(
        "UPDATE chat_conversations SET lesson_frame_json = "
        "COALESCE(lesson_frame_json, '{}'::jsonb) || "
        "'{\"schema_version\": \"lesson-frame-v2\"}'::jsonb"
    )
    op.execute(
        "UPDATE chat_lesson_history SET lesson_frame_json = "
        "COALESCE(lesson_frame_json, '{}'::jsonb) || "
        "'{\"schema_version\": \"lesson-frame-v2\"}'::jsonb"
    )


def downgrade() -> None:
    op.execute(
        "UPDATE chat_conversations SET student_profile_json = student_profile_json - 'schema_version'"
    )
    op.execute(
        "UPDATE chat_conversations SET lesson_frame_json = lesson_frame_json - 'schema_version'"
    )
    op.execute(
        "UPDATE chat_lesson_history SET lesson_frame_json = lesson_frame_json - 'schema_version'"
    )
