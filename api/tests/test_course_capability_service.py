"""Contracts for installed-course discovery and honest goal coverage."""

from app.services.course_capability_service import (
    build_language_capability,
    list_course_capabilities,
)


def test_language_capability_separates_frequency_list_from_deliverable_content(
    db_session,
    sample_languages,
    sample_sentences,
):
    capability = build_language_capability(db_session, sample_languages["en"])

    assert capability.course_available is True
    assert capability.frequency_lexicon_count == 14
    assert capability.deliverable_word_count == 2
    assert capability.deliverable_sentence_count == 2
    assert capability.max_deliverable_rank == 100
    goal_100 = next(goal for goal in capability.goals if goal.rank == 100)
    assert goal_100.frequency_lexicon_count == 12
    assert goal_100.deliverable_word_count == 2
    assert goal_100.content_status == "partial"


def test_configured_language_without_deliverable_content_is_not_advertised_as_course(
    db_session,
    sample_languages,
):
    capability = build_language_capability(db_session, sample_languages["fr"])

    assert capability.course_available is False
    assert capability.deliverable_word_count == 0
    assert all(goal.content_status == "unavailable" for goal in capability.goals)


def test_capabilities_payload_has_explicit_claim_and_schema(
    db_session,
    sample_languages,
    sample_sentences,
):
    payload = list_course_capabilities(db_session)

    assert payload["schema_version"] == "course-capabilities-v1"
    assert payload["goal_kind"] == "frequency_rank_target"
    assert payload["availability_claim"] == "local_deliverable_content_not_language_proficiency"
    assert {item["code"] for item in payload["languages"]} == {"en", "fr", "pt"}
