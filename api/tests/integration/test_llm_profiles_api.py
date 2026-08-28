"""Data-boundary metadata for selectable Chat Coach providers."""


def test_opencode_catalog_requires_versioned_text_consent(client, monkeypatch):
    monkeypatch.setenv("CHAT_LLM_PROVIDER", "opencode")

    response = client.get("/api/v1/llm-profiles")

    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["runtime_provider"] == "opencode"
    assert payload["requires_external_data_consent"] is True
    assert payload["consent_policy_version"] == "cloud-chat-text-v1"
    assert payload["external_data_categories"] == [
        "learner_chat_text",
        "recent_conversation_context",
        "derived_pedagogical_context",
    ]
    assert payload["local_only_categories"] == [
        "audio",
        "computer_files",
        "tools",
        "filesystem_paths",
    ]


def test_mock_catalog_never_requests_external_data_consent(client, monkeypatch):
    monkeypatch.setenv("CHAT_LLM_PROVIDER", "mock")

    response = client.get("/api/v1/llm-profiles")

    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["runtime_provider"] == "mock"
    assert payload["requires_external_data_consent"] is False
    assert payload["consent_policy_version"] is None
    assert payload["external_data_categories"] == []
