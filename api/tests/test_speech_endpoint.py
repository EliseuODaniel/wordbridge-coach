"""HTTP boundary tests for bounded local speech uploads."""

from fastapi.testclient import TestClient
import pytest

from app.api.api_v1.endpoints import speech as speech_endpoint
from app.main import app
from app.schemas.speech import SpeechTranscriptionResponse
from app.schemas.speech import SpeechAssessmentResponse, SpeechWordFeedback
from app.models import PedagogicalObservation


pytestmark = pytest.mark.usefixtures("db")


def test_speech_capabilities_do_not_overclaim_pronunciation_scoring(monkeypatch):
    async def available():
        return True

    monkeypatch.setattr(speech_endpoint.speech_service, "is_available", available)
    with TestClient(app) as client:
        response = client.get("/api/v1/speech/capabilities")

    assert response.status_code == 200
    payload = response.json()
    assert payload["assessment_kind"] == "recognition_clarity"
    assert payload["phoneme_scoring"] is False
    assert payload["prosody_scoring"] is False
    assert "not a phoneme-level" in payload["pronunciation_claim"]


def test_transcribe_accepts_supported_audio_without_persisting(monkeypatch):
    captured: dict[str, object] = {}

    async def fake_transcribe(**kwargs):
        captured.update(kwargs)
        return SpeechTranscriptionResponse(
            transcript="Hello from the microphone",
            language=kwargs["language"],
            notice="Processado localmente e descartado.",
        )

    monkeypatch.setattr(speech_endpoint.speech_service, "transcribe", fake_transcribe)
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/speech/transcribe",
            data={"language": "en"},
            files={"audio": ("sample.webm", b"\x1a\x45\xdf\xa3webm-bytes", "audio/webm")},
        )

    assert response.status_code == 200
    assert response.json()["transcript"] == "Hello from the microphone"
    assert response.json()["stored"] is False
    assert captured["audio_bytes"] == b"\x1a\x45\xdf\xa3webm-bytes"
    assert captured["content_type"] == "audio/webm"


def test_transcribe_rejects_unknown_media_type_before_calling_asr():
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/speech/transcribe",
            files={"audio": ("sample.txt", b"not-audio", "text/plain")},
        )

    assert response.status_code == 415
    assert response.json()["detail"] == "Formato de áudio não suportado."


def test_transcribe_rejects_spoofed_audio_content():
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/speech/transcribe",
            files={"audio": ("sample.webm", b"not-really-webm", "audio/webm")},
        )

    assert response.status_code == 422
    assert "não corresponde" in response.json()["detail"]


def test_transcribe_rejects_upload_over_configured_limit(monkeypatch):
    monkeypatch.setattr(speech_endpoint.settings, "SPEECH_ASR_MAX_BYTES", 4)
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/speech/transcribe",
            files={"audio": ("sample.webm", b"too-large", "audio/webm")},
        )

    assert response.status_code == 413
    assert "excede" in response.json()["detail"]


def test_assess_records_private_adaptive_evidence(
    monkeypatch,
    client,
    db_session,
    test_user,
    sample_cards,
):
    card = sample_cards["en_book"]
    events: list[str] = []
    complete_read_transaction = speech_endpoint.complete_read_transaction

    def observed_complete_read_transaction(db):
        complete_read_transaction(db)
        events.append("read_transaction_completed")

    async def fake_assess(**kwargs):
        assert events == ["read_transaction_completed"]
        events.append("assessment_started")
        return SpeechAssessmentResponse(
            transcript="I am reading a look",
            language=kwargs["language"],
            notice="Processado localmente e descartado.",
            expected_text=kwargs["expected_text"],
            clarity="mostly_clear",
            matched_words=4,
            expected_words=5,
            words=[
                SpeechWordFeedback(expected=word, status="matched" if word != "book" else "different", heard=None)
                for word in ("I", "am", "reading", "a", "book")
            ],
            extra_words=[],
            limitation="Não mede sotaque.",
        )

    monkeypatch.setattr(speech_endpoint.speech_service, "assess", fake_assess)
    monkeypatch.setattr(
        speech_endpoint,
        "complete_read_transaction",
        observed_complete_read_transaction,
    )
    response = client.post(
        "/api/v1/speech/assess",
        data={
            "language": "en",
            "expected_text": "I am reading a book.",
            "user_id": str(test_user.id),
            "card_id": str(card.id),
            "sentence_id": str(card.sentence_id),
            "attempt_number": "1",
            "reference_plays": "1",
        },
        files={"audio": ("sample.webm", b"\x1a\x45\xdf\xa3webm-bytes", "audio/webm")},
    )

    assert response.status_code == 200
    assert events == ["read_transaction_completed", "assessment_started"]
    assert response.json()["adaptive_action"] == "retry_same"
    assert response.json()["focus_words"] == ["book"]
    observation = db_session.query(PedagogicalObservation).filter(
        PedagogicalObservation.user_id == test_user.id,
        PedagogicalObservation.mode == "speaking",
    ).one()
    assert observation.learner_answer is None
    assert observation.metadata_json["audio_stored"] is False
    assert observation.metadata_json["transcript_stored"] is False
