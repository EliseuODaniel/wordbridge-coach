"""Local ASR transport and honest word-recognition comparison.

This module deliberately does not call the result a pronunciation score. A general
speech recognizer can show what it understood; it cannot reliably diagnose phonemes,
stress, rhythm, or prosody without a dedicated pronunciation-assessment model.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
import re
import unicodedata

import httpx

from app.core.config import settings
from app.schemas.speech import (
    SpeechAssessmentResponse,
    SpeechTranscriptionResponse,
    SpeechWordFeedback,
)


SPEECH_NOTICE = (
    "O áudio e a transcrição são processados localmente e descartados; "
    "quando a atividade identifica o aluno, somente a evidência pedagógica derivada é salva."
)
ASSESSMENT_LIMITATION = (
    "Esta comparação mostra o que o reconhecedor entendeu; não mede sotaque, "
    "fonemas, ritmo ou prosódia."
)
_TOKEN_PATTERN = re.compile(r"[^\W_]+(?:['’][^\W_]+)?", re.UNICODE)
_MIME_EXTENSIONS = {
    "audio/webm": ".webm",
    "video/webm": ".webm",
    "audio/ogg": ".ogg",
    "audio/mp4": ".m4a",
    "audio/mpeg": ".mp3",
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
}


class SpeechServiceUnavailable(RuntimeError):
    """Raised when the optional local ASR service cannot serve a request."""


@dataclass(frozen=True)
class _Token:
    display: str
    normalized: str


def supported_audio_types() -> frozenset[str]:
    return frozenset(_MIME_EXTENSIONS)


def _normalize_word(value: str) -> str:
    folded = unicodedata.normalize("NFKD", value.casefold().replace("’", "'"))
    return "".join(character for character in folded if not unicodedata.combining(character))


def _tokens(value: str) -> list[_Token]:
    return [
        _Token(display=match.group(0), normalized=_normalize_word(match.group(0)))
        for match in _TOKEN_PATTERN.finditer(value)
    ]


def _align_words(expected_text: str, transcript: str) -> tuple[list[SpeechWordFeedback], list[str]]:
    expected = _tokens(expected_text)
    heard = _tokens(transcript)
    rows = len(expected) + 1
    columns = len(heard) + 1
    costs = [[0] * columns for _ in range(rows)]
    operations = [[""] * columns for _ in range(rows)]

    for row in range(1, rows):
        costs[row][0] = row
        operations[row][0] = "missing"
    for column in range(1, columns):
        costs[0][column] = column
        operations[0][column] = "extra"

    for row in range(1, rows):
        for column in range(1, columns):
            is_match = expected[row - 1].normalized == heard[column - 1].normalized
            candidates = (
                (costs[row - 1][column - 1] + (0 if is_match else 1), "matched" if is_match else "different"),
                (costs[row - 1][column] + 1, "missing"),
                (costs[row][column - 1] + 1, "extra"),
            )
            costs[row][column], operations[row][column] = min(candidates, key=lambda item: item[0])

    feedback_reversed: list[SpeechWordFeedback] = []
    extras_reversed: list[str] = []
    row = len(expected)
    column = len(heard)
    while row > 0 or column > 0:
        operation = operations[row][column]
        if operation in {"matched", "different"}:
            feedback_reversed.append(SpeechWordFeedback(
                expected=expected[row - 1].display,
                status=operation,
                heard=None if operation == "matched" else heard[column - 1].display,
            ))
            row -= 1
            column -= 1
        elif operation == "missing":
            feedback_reversed.append(SpeechWordFeedback(
                expected=expected[row - 1].display,
                status="missing",
            ))
            row -= 1
        else:
            extras_reversed.append(heard[column - 1].display)
            column -= 1

    return list(reversed(feedback_reversed)), list(reversed(extras_reversed))


def build_recognition_assessment(
    *,
    expected_text: str,
    transcript: str,
    language: str,
) -> SpeechAssessmentResponse:
    words, extra_words = _align_words(expected_text, transcript)
    if not words:
        raise ValueError("expected_text must contain at least one word")
    matched_words = sum(word.status == "matched" for word in words)
    ratio = matched_words / len(words)
    if ratio >= 0.9 and not extra_words:
        clarity = "clear"
    elif ratio >= 0.6:
        clarity = "mostly_clear"
    else:
        clarity = "try_again"
    return SpeechAssessmentResponse(
        transcript=transcript.strip(),
        language=language,
        notice=SPEECH_NOTICE,
        expected_text=expected_text,
        clarity=clarity,
        matched_words=matched_words,
        expected_words=len(words),
        words=words,
        extra_words=extra_words,
        limitation=ASSESSMENT_LIMITATION,
    )


class LocalSpeechService:
    """Bounded adapter around the isolated whisper.cpp HTTP server."""

    def __init__(self, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._semaphore = asyncio.Semaphore(settings.SPEECH_ASR_MAX_CONCURRENT)
        self._transport = transport

    async def is_available(self) -> bool:
        timeout = httpx.Timeout(settings.SPEECH_ASR_HEALTH_TIMEOUT_S)
        try:
            async with httpx.AsyncClient(timeout=timeout, transport=self._transport) as client:
                response = await client.get(f"{settings.SPEECH_ASR_URL.rstrip('/')}/health")
            return response.status_code == 200
        except (httpx.HTTPError, ValueError):
            return False

    async def transcribe(
        self,
        *,
        audio_bytes: bytes,
        content_type: str,
        language: str,
    ) -> SpeechTranscriptionResponse:
        extension = _MIME_EXTENSIONS[content_type]
        timeout = httpx.Timeout(settings.SPEECH_ASR_TIMEOUT_S, connect=3.0)
        try:
            async with self._semaphore:
                async with httpx.AsyncClient(timeout=timeout, transport=self._transport) as client:
                    response = await client.post(
                        f"{settings.SPEECH_ASR_URL.rstrip('/')}/inference",
                        files={"file": (f"recording{extension}", audio_bytes, content_type)},
                        data={
                            "language": language,
                            "temperature": "0.0",
                            "response_format": "json",
                        },
                    )
            response.raise_for_status()
            payload = response.json()
        except (httpx.HTTPError, ValueError, KeyError) as error:
            raise SpeechServiceUnavailable("local speech recognition is unavailable") from error

        transcript = payload.get("text")
        if not isinstance(transcript, str):
            raise SpeechServiceUnavailable("local speech recognition returned an invalid response")
        return SpeechTranscriptionResponse(
            transcript=transcript.strip(),
            language=language,
            notice=SPEECH_NOTICE,
        )

    async def assess(
        self,
        *,
        audio_bytes: bytes,
        content_type: str,
        language: str,
        expected_text: str,
    ) -> SpeechAssessmentResponse:
        transcription = await self.transcribe(
            audio_bytes=audio_bytes,
            content_type=content_type,
            language=language,
        )
        return build_recognition_assessment(
            expected_text=expected_text,
            transcript=transcription.transcript,
            language=language,
        )


speech_service = LocalSpeechService()
