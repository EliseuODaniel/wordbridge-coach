"""Integration tests for Users API"""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.time import utc_now
from app.models import ReviewEvent
from app.models.user_card_state import MemoryStage


@pytest.mark.integration
class TestUsersAPI:
    """Test Users API endpoints"""

    def test_list_users_empty(self, client: TestClient):
        """Test listing users when database is empty"""
        response = client.get("/api/v1/users/")
        assert response.status_code == 200, response.text
        assert response.json() == []

    def test_create_user_basic(self, client: TestClient, sample_languages, sample_sentences):
        """Test creating a basic user"""
        user_data = {
            "username": "newuser",
            "language_preference": "pt",
            "target_language": "en",
            "word_goal_rank": 500
        }

        response = client.post("/api/v1/users/", json=user_data)

        assert response.status_code == 200, response.text
        data = response.json()
        assert data["username"] == "newuser"
        assert data["language_preference"] == "pt"
        assert "id" in data
        assert "created_at" in data

    def test_create_user_with_goal_100(self, client: TestClient, sample_languages, sample_sentences):
        """Test creating user with specific word goal rank"""
        user_data = {
            "username": "goal100user",
            "language_preference": "pt",
            "target_language": "en",
            "word_goal_rank": 100
        }

        response = client.post("/api/v1/users/", json=user_data)

        assert response.status_code == 200
        data = response.json()
        assert data["username"] == "goal100user"

    def test_create_user_rejects_target_without_deliverable_course(self, client: TestClient, sample_languages):
        """Configured language is not selectable until it has deliverable content."""
        user_data = {
            "username": "frenchlearner",
            "language_preference": "pt",
            "target_language": "fr",
            "word_goal_rank": 100
        }

        response = client.post("/api/v1/users/", json=user_data)

        assert response.status_code == 422
        assert response.json()["detail"]["error"] == "Course content unavailable"

    def test_create_user_duplicate_username(self, client: TestClient, sample_languages, sample_sentences):
        """Test creating user with duplicate username fails"""
        user_data = {
            "username": "duplicate",
            "language_preference": "pt",
            "target_language": "en",
            "word_goal_rank": 100
        }

        # Create first user
        response1 = client.post("/api/v1/users/", json=user_data)
        assert response1.status_code == 200

        # Try to create duplicate
        response2 = client.post("/api/v1/users/", json=user_data)
        assert response2.status_code == 409
        assert "already taken" in response2.json()["detail"]["message"]

    def test_get_user_by_id(self, client: TestClient, test_user):
        """Test getting user by ID"""
        response = client.get(f"/api/v1/users/{test_user.id}")

        assert response.status_code == 200
        data = response.json()
        assert data["id"] == str(test_user.id)
        assert data["username"] == test_user.username

    def test_get_nonexistent_user(self, client: TestClient):
        """Test getting non-existent user returns 404"""
        fake_id = "00000000-0000-0000-0000-000000000000"
        response = client.get(f"/api/v1/users/{fake_id}")

        assert response.status_code == 404
        assert "not found" in response.json()["detail"]["message"]

    def test_update_user_username(self, client: TestClient, test_user):
        """Test updating user username"""
        update_data = {
            "username": "updatedusername"
        }

        response = client.patch(f"/api/v1/users/{test_user.id}", json=update_data)

        assert response.status_code == 200
        data = response.json()
        assert data["username"] == "updatedusername"

    def test_update_user_target_language_resets_progress(
        self, client: TestClient, test_user, user_card_states, db_session
    ):
        """Test that changing target language resets and reinitializes user progress"""
        from app.models import UserCardState, UserWordStats

        # Count initial states (from old language)
        initial_states = db_session.query(UserCardState).filter(
            UserCardState.user_id == test_user.id
        ).count()
        initial_word_stats = db_session.query(UserWordStats).filter(
            UserWordStats.user_id == test_user.id
        ).count()
        assert initial_states > 0

        # Change target language to French
        update_data = {"target_language": "fr"}
        response = client.patch(f"/api/v1/users/{test_user.id}", json=update_data)

        assert response.status_code == 200

        # Verify old progress was deleted (should be fewer or equal states)
        final_states = db_session.query(UserCardState).filter(
            UserCardState.user_id == test_user.id
        ).count()
        final_word_stats = db_session.query(UserWordStats).filter(
            UserWordStats.user_id == test_user.id
        ).count()

        # Old word stats should be deleted
        assert final_word_stats == 0

        # Card states should be reset (may have new cards for new language)
        # The important thing is that the old cards were removed
        # New cards should exist for the new language
        assert final_states > 0

    def test_target_language_change_requires_explicit_history_reset(
        self,
        client: TestClient,
        test_user,
        user_card_states,
        db_session,
    ):
        db_session.add(ReviewEvent(
            user_id=test_user.id,
            card_id=user_card_states[0].card_id,
            quality=5,
            response_time_ms=400,
            user_answer="book",
            correct_answer="book",
            was_correct=True,
            created_at=utc_now(),
        ))
        db_session.commit()

        refused = client.patch(
            f"/api/v1/users/{test_user.id}",
            json={"target_language": "fr"},
        )

        assert refused.status_code == 409
        assert refused.json()["detail"]["error"] == "Learning history reset required"
        db_session.refresh(test_user)
        assert test_user.target_language_obj.code == "en"
        assert db_session.query(ReviewEvent).filter(ReviewEvent.user_id == test_user.id).count() == 1

        accepted = client.patch(
            f"/api/v1/users/{test_user.id}",
            json={"target_language": "fr", "reset_learning_history": True},
        )

        assert accepted.status_code == 200
        assert accepted.json()["target_language"] == "fr"
        assert db_session.query(ReviewEvent).filter(ReviewEvent.user_id == test_user.id).count() == 0

    def test_update_user_native_language(self, client: TestClient, test_user):
        """Test updating user native language"""
        update_data = {
            "language_preference": "en"
        }

        response = client.patch(f"/api/v1/users/{test_user.id}", json=update_data)

        assert response.status_code == 200
        data = response.json()
        assert data["language_preference"] == "en"

    def test_export_user_data_is_scoped_versioned_and_excludes_credentials(
        self,
        client: TestClient,
        test_user,
        test_user_french,
        db_session,
    ):
        from app.models import ChatConversation, ChatMessage

        test_user.password_hash = "must-never-leave-the-api"
        own_conversation = ChatConversation(
            user_id=test_user.id,
            title="My portable conversation",
            student_profile_json={},
            lesson_frame_json={},
        )
        other_conversation = ChatConversation(
            user_id=test_user_french.id,
            title="Other learner private conversation",
            student_profile_json={},
            lesson_frame_json={},
        )
        db_session.add_all([own_conversation, other_conversation])
        db_session.flush()
        db_session.add_all([
            ChatMessage(
                conversation_id=own_conversation.id,
                role="user",
                content="This belongs to the exported learner.",
            ),
            ChatMessage(
                conversation_id=other_conversation.id,
                role="user",
                content="This must stay out of the export.",
            ),
        ])
        db_session.commit()

        response = client.get(f"/api/v1/users/{test_user.id}/export")

        assert response.status_code == 200, response.text
        assert response.headers["cache-control"] == "no-store"
        assert "attachment; filename=" in response.headers["content-disposition"]
        payload = response.json()
        assert payload["export_version"] == "wordbridge-learner-export-v1"
        assert payload["profile"]["id"] == str(test_user.id)
        assert "password_hash" not in payload["profile"]
        assert payload["excluded_fields"] == ["password_hash"]
        assert payload["record_counts"]["chat_conversations"] == 1
        assert payload["record_counts"]["chat_messages"] == 1
        serialized = response.text
        assert "This belongs to the exported learner." in serialized
        assert "This must stay out of the export." not in serialized
        assert "must-never-leave-the-api" not in serialized

    def test_export_user_data_returns_404_for_unknown_profile(self, client: TestClient):
        response = client.get(
            "/api/v1/users/00000000-0000-0000-0000-000000000000/export"
        )

        assert response.status_code == 404

    def test_delete_user(self, client: TestClient, test_user, user_card_states, db_session):
        """Test deleting user and associated data"""
        from app.models import PedagogicalObservation, UserCardState, User, UserLLMPreferences

        # Store user ID before any session operations
        user_id = test_user.id

        # Verify user exists
        user = db_session.query(User).filter(User.id == user_id).first()
        assert user is not None
        db_session.add(UserLLMPreferences(
            user_id=user_id,
            chat_model_profile="muse-spark-1.2-free",
            teacher_model_profile="muse-spark-1.2-free",
        ))
        db_session.add(PedagogicalObservation(
            user_id=user_id,
            event_type="speech_assessed",
            mode="speaking",
            task_type="read_aloud",
            modality="speaking",
            was_correct=False,
            score=0.5,
            hints_used=0,
            attempts=1,
            scaffold_level="independent",
            was_independent=True,
        ))
        db_session.commit()

        # Delete user
        response = client.delete(f"/api/v1/users/{user_id}")

        assert response.status_code == 200
        data = response.json()
        assert "deleted successfully" in data["message"]

        # Verify user and associated data are deleted
        user = db_session.query(User).filter(User.id == user_id).first()
        assert user is None

        card_states = db_session.query(UserCardState).filter(
            UserCardState.user_id == user_id
        ).count()
        assert card_states == 0
        assert db_session.query(UserLLMPreferences).filter(
            UserLLMPreferences.user_id == user_id,
        ).count() == 0
        assert db_session.query(PedagogicalObservation).filter(
            PedagogicalObservation.user_id == user_id,
        ).count() == 0

    def test_list_users_multiple(self, client: TestClient, test_user, test_user_french):
        """Test listing multiple users"""
        response = client.get("/api/v1/users/")

        assert response.status_code == 200
        data = response.json()
        assert len(data) >= 2

        usernames = [user["username"] for user in data]
        assert test_user.username in usernames
        assert test_user_french.username in usernames

    def test_profile_summaries_include_batched_stats_and_latest_placement(
        self,
        client: TestClient,
        db_session: Session,
        test_user,
        user_card_states,
    ):
        user_card_states[0].status = MemoryStage.MATURE
        for was_correct in (True, False):
            db_session.add(ReviewEvent(
                user_id=test_user.id,
                card_id=user_card_states[0].card_id,
                quality=5 if was_correct else 1,
                response_time_ms=500,
                user_answer='answer',
                correct_answer='answer',
                was_correct=was_correct,
                created_at=utc_now(),
            ))
        db_session.commit()
        placement = client.post(
            f"/api/v1/learning/users/{test_user.id}/placement",
            json={"self_report": {
                "reading": 3,
                "listening": 2,
                "writing": 3,
                "speaking": 2,
            }},
        )
        assert placement.status_code == 200

        response = client.get('/api/v1/users/summaries')

        assert response.status_code == 200, response.text
        summary = next(item for item in response.json() if item['id'] == str(test_user.id))
        assert summary['stats'] == {"mastered_words": 1, "accuracy": 50}
        assert summary['placement']['id'] == placement.json()['id']
        assert summary['placement']['certification_claim'] is False

    def test_user_initialization_creates_card_states(
        self, client: TestClient, sample_languages, sample_cards, db_session
    ):
        """Test that new user gets initial card states created"""
        from app.models import UserCardState

        user_data = {
            "username": "init_test_user",
            "language_preference": "pt",
            "target_language": "en",
            "word_goal_rank": 100
        }

        response = client.post("/api/v1/users/", json=user_data)
        assert response.status_code == 200

        user_id = response.json()["id"]

        # Check that UserCardState records were created
        card_states = db_session.query(UserCardState).filter(
            UserCardState.user_id == user_id
        ).count()

        # Should have created some card states (not checking exact number as it depends on available cards)
        assert card_states > 0
