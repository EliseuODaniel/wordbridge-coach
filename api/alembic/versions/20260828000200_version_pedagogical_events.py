"""version pedagogical events and link lexical evidence

Revision ID: 20260828000200
Revises: 20260828000100
Create Date: 2026-08-28 00:02:00
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "20260828000200"
down_revision = "20260828000100"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "pedagogical_observation",
        sa.Column("lexical_sense_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_pedagogical_observation_lexical_sense",
        "pedagogical_observation",
        "lexical_sense",
        ["lexical_sense_id"],
        ["id"],
    )
    op.create_index(
        "ix_pedagogical_observation_lexical_sense_id",
        "pedagogical_observation",
        ["lexical_sense_id"],
    )
    op.add_column(
        "pedagogical_observation",
        sa.Column(
            "event_schema_version",
            sa.String(40),
            nullable=False,
            server_default="pedagogy-event-v1",
        ),
    )
    op.add_column(
        "pedagogical_observation",
        sa.Column(
            "evidence_source",
            sa.String(40),
            nullable=False,
            server_default="legacy",
        ),
    )
    op.execute(
        "UPDATE pedagogical_observation AS observation "
        "SET lexical_sense_id = word.lexical_sense_id "
        "FROM sentence AS sentence_row "
        "JOIN word ON word.id = sentence_row.word_id "
        "WHERE observation.sentence_id = sentence_row.id "
        "AND word.lexical_sense_id IS NOT NULL"
    )
    op.execute(
        "UPDATE pedagogical_observation SET evidence_source = CASE "
        "WHEN event_type = 'answer_submitted' THEN 'objective_answer' "
        "WHEN event_type = 'speech_assessed' THEN 'local_asr' "
        "WHEN event_type = 'chat_teacher_analysis' THEN 'llm_formative' "
        "ELSE 'legacy' END"
    )


def downgrade() -> None:
    op.drop_column("pedagogical_observation", "evidence_source")
    op.drop_column("pedagogical_observation", "event_schema_version")
    op.drop_index("ix_pedagogical_observation_lexical_sense_id", table_name="pedagogical_observation")
    op.drop_constraint(
        "fk_pedagogical_observation_lexical_sense",
        "pedagogical_observation",
        type_="foreignkey",
    )
    op.drop_column("pedagogical_observation", "lexical_sense_id")
