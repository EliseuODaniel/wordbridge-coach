"""HTTP contract for locally installed course capabilities."""

from fastapi.testclient import TestClient


def test_course_capabilities_exposes_available_and_unavailable_languages(
    client: TestClient,
    sample_languages,
    sample_sentences,
):
    response = client.get("/api/v1/course-capabilities")

    assert response.status_code == 200
    payload = response.json()
    assert payload["schema_version"] == "course-capabilities-v1"
    by_code = {language["code"]: language for language in payload["languages"]}
    assert by_code["en"]["course_available"] is True
    assert by_code["en"]["deliverable_word_count"] == 2
    assert by_code["fr"]["course_available"] is True
    assert by_code["pt"]["course_available"] is False
