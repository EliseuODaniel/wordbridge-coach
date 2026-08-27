"""Focused contracts for local speech transcription and honest feedback."""

import httpx
import pytest

from app.services.speech_assessment_service import (
    LocalSpeechService,
    SpeechServiceUnavailable,
    build_recognition_assessment,
)


def test_recognition_assessment_matches_case_punctuation_and_written_accents():
    result = build_recognition_assessment(
        expected_text="I ordered a café today.",
        transcript="i ordered a cafe today",
        language="en",
    )

    assert result.clarity == "clear"
    assert result.matched_words == 5
    assert result.expected_words == 5
    assert result.extra_words == []
    assert all(word.status == "matched" for word in result.words)


def test_recognition_assessment_exposes_different_missing_and_extra_words():
    result = build_recognition_assessment(
        expected_text="We take the bus home",
        transcript="we took a bus home today",
        language="en",
    )

    assert result.clarity == "mostly_clear"
    assert result.matched_words == 3
    assert result.expected_words == 5
    assert [(word.expected, word.status) for word in result.words] == [
        ("We", "matched"),
        ("take", "different"),
        ("the", "different"),
        ("bus", "matched"),
        ("home", "matched"),
    ]
    assert result.extra_words == ["today"]
    assert "não mede sotaque" in result.limitation


@pytest.mark.asyncio
async def test_local_speech_service_uses_whisper_json_contract(monkeypatch):
    async def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/inference"
        assert request.method == "POST"
        assert "multipart/form-data" in request.headers["content-type"]
        return httpx.Response(200, json={"text": "  This is clear.  "})

    service = LocalSpeechService(transport=httpx.MockTransport(handler))
    result = await service.transcribe(
        audio_bytes=b"fake-webm",
        content_type="audio/webm",
        language="en",
    )

    assert result.transcript == "This is clear."
    assert result.local_processing is True
    assert result.stored is False


@pytest.mark.asyncio
async def test_local_speech_service_sanitizes_upstream_failure():
    async def handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(500, json={"error": "internal model path"})

    service = LocalSpeechService(transport=httpx.MockTransport(handler))

    with pytest.raises(SpeechServiceUnavailable, match="unavailable"):
        await service.transcribe(
            audio_bytes=b"fake-webm",
            content_type="audio/webm",
            language="en",
        )
