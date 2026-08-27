"""Privacy-bounded local speech endpoints."""

from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status

from app.core.config import settings
from app.schemas.speech import (
    SpeechAssessmentResponse,
    SpeechCapabilitiesResponse,
    SpeechTranscriptionResponse,
)
from app.services.speech_assessment_service import (
    SPEECH_NOTICE,
    SpeechServiceUnavailable,
    speech_service,
    supported_audio_types,
)


router = APIRouter()
_ALLOWED_LANGUAGES = {"auto", "en", "es", "fr", "pt"}


def _matches_audio_signature(content: bytes, content_type: str) -> bool:
    if content_type in {"audio/webm", "video/webm"}:
        return content.startswith(b"\x1a\x45\xdf\xa3")
    if content_type == "audio/ogg":
        return content.startswith(b"OggS")
    if content_type in {"audio/wav", "audio/x-wav"}:
        return len(content) >= 12 and content.startswith(b"RIFF") and content[8:12] == b"WAVE"
    if content_type == "audio/mp4":
        return len(content) >= 12 and content[4:8] == b"ftyp"
    if content_type == "audio/mpeg":
        return content.startswith(b"ID3") or (
            len(content) >= 2 and content[0] == 0xFF and content[1] & 0xE0 == 0xE0
        )
    return False


def _validate_language(language: str) -> str:
    normalized = language.strip().lower()
    if normalized not in _ALLOWED_LANGUAGES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Idioma de transcrição não suportado.",
        )
    return normalized


async def _read_bounded_audio(audio: UploadFile) -> tuple[bytes, str]:
    content_type = (audio.content_type or "").split(";", 1)[0].strip().lower()
    if content_type not in supported_audio_types():
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Formato de áudio não suportado.",
        )

    chunks: list[bytes] = []
    size = 0
    while chunk := await audio.read(64 * 1024):
        size += len(chunk)
        if size > settings.SPEECH_ASR_MAX_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="A gravação excede o limite local permitido.",
            )
        chunks.append(chunk)
    if size == 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A gravação está vazia.",
        )
    content = b"".join(chunks)
    if not _matches_audio_signature(content, content_type):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="O conteúdo da gravação não corresponde ao formato informado.",
        )
    return content, content_type


@router.get("/capabilities", response_model=SpeechCapabilitiesResponse)
async def get_speech_capabilities() -> SpeechCapabilitiesResponse:
    return SpeechCapabilitiesResponse(
        available=await speech_service.is_available(),
        max_duration_seconds=settings.SPEECH_ASR_MAX_DURATION_S,
        max_upload_bytes=settings.SPEECH_ASR_MAX_BYTES,
        notice=SPEECH_NOTICE,
    )


@router.post("/transcribe", response_model=SpeechTranscriptionResponse)
async def transcribe_speech(
    audio: Annotated[UploadFile, File(...)],
    language: Annotated[str, Form()] = "auto",
) -> SpeechTranscriptionResponse:
    try:
        audio_bytes, content_type = await _read_bounded_audio(audio)
        return await speech_service.transcribe(
            audio_bytes=audio_bytes,
            content_type=content_type,
            language=_validate_language(language),
        )
    except SpeechServiceUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="A transcrição local não está disponível. Ative o perfil speech.",
        ) from error
    finally:
        await audio.close()


@router.post("/assess", response_model=SpeechAssessmentResponse)
async def assess_speech(
    audio: Annotated[UploadFile, File(...)],
    expected_text: Annotated[str, Form(min_length=1, max_length=500)],
    language: Annotated[str, Form()] = "en",
) -> SpeechAssessmentResponse:
    try:
        audio_bytes, content_type = await _read_bounded_audio(audio)
        return await speech_service.assess(
            audio_bytes=audio_bytes,
            content_type=content_type,
            language=_validate_language(language),
            expected_text=expected_text.strip(),
        )
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A frase esperada precisa conter ao menos uma palavra.",
        ) from error
    except SpeechServiceUnavailable as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="A transcrição local não está disponível. Ative o perfil speech.",
        ) from error
    finally:
        await audio.close()
