"""Contracts for local speech transcription and recognition-clarity feedback."""

from typing import Literal

from pydantic import BaseModel, Field


class SpeechCapabilitiesResponse(BaseModel):
    available: bool
    provider: Literal["whisper.cpp"] = "whisper.cpp"
    model: str = "base-multilingual"
    local_processing: bool = True
    stored: bool = False
    max_duration_seconds: int
    max_upload_bytes: int
    assessment_kind: Literal["recognition_clarity"] = "recognition_clarity"
    notice: str


class SpeechTranscriptionResponse(BaseModel):
    transcript: str
    language: str
    provider: Literal["whisper.cpp"] = "whisper.cpp"
    local_processing: bool = True
    stored: bool = False
    notice: str


class SpeechWordFeedback(BaseModel):
    expected: str
    status: Literal["matched", "missing", "different"]
    heard: str | None = None


class SpeechAssessmentResponse(SpeechTranscriptionResponse):
    expected_text: str
    clarity: Literal["clear", "mostly_clear", "try_again"]
    matched_words: int = Field(ge=0)
    expected_words: int = Field(ge=1)
    words: list[SpeechWordFeedback]
    extra_words: list[str]
    limitation: str
