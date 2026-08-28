"""Learning-domain placement and graph API contracts."""


def test_learning_api_creates_placement_and_returns_competency_graph(client, test_user):
    created = client.post(
        f"/api/v1/learning/users/{test_user.id}/placement",
        json={
            "self_report": {
                "reading": 3,
                "listening": 2,
                "writing": 3,
                "speaking": 2,
            }
        },
    )
    assert created.status_code == 200
    assert created.json()["certification_claim"] is False

    latest = client.get(f"/api/v1/learning/users/{test_user.id}/placement")
    assert latest.status_code == 200
    assert latest.json()["id"] == created.json()["id"]

    graph = client.get(f"/api/v1/learning/users/{test_user.id}/competencies")
    assert graph.status_code == 200
    payload = graph.json()
    assert payload["catalog_version"] == "en-core-v2"
    topic_exchange = next(
        skill for skill in payload["skills"]
        if skill["code"] == "en.interaction.topic_exchange"
    )
    assert topic_exchange["parent_code"] == "en.interaction"
    assert {item["code"] for item in topic_exchange["prerequisites"]} == {
        "en.interaction.questions",
        "en.speaking.short_turns",
    }


def test_learning_api_exposes_versioned_interaction_and_mediation_missions(client):
    response = client.get("/api/v1/learning/missions")

    assert response.status_code == 200
    payload = response.json()
    assert payload["catalog_version"] == "communication-missions-v1"
    assert {mission["mission_type"] for mission in payload["missions"]} == {
        "interaction",
        "mediation",
    }
    mediation = next(item for item in payload["missions"] if item["mission_type"] == "mediation")
    assert mediation["target_skill_code"] == "en.mediation.relay_main_point"
    assert len(mediation["success_criteria"]) == 3
