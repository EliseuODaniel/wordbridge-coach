"""HTTP boundary tests for bounded local speech uploads."""

from fastapi.testclient import TestClient

from app.api.api_v1.endpoints import speech as speech_endpoint
from app.main import app
from app.schemas.speech import SpeechTranscriptionResponse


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
