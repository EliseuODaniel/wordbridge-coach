"""Version identifiers and boundary helpers for persisted pedagogy payloads."""

from __future__ import annotations

from typing import Any


STUDENT_PROFILE_SCHEMA_VERSION = "student-profile-v2"
LESSON_FRAME_SCHEMA_VERSION = "lesson-frame-v2"


def version_student_profile(payload: dict[str, Any] | None) -> dict[str, Any]:
    """Return a copy marked with the schema used by current writers."""
    versioned = dict(payload or {})
    versioned["schema_version"] = STUDENT_PROFILE_SCHEMA_VERSION
    return versioned


def version_lesson_frame(payload: dict[str, Any] | None) -> dict[str, Any]:
    """Return a copy marked with the schema used by current writers."""
    versioned = dict(payload or {})
    versioned["schema_version"] = LESSON_FRAME_SCHEMA_VERSION
    return versioned
