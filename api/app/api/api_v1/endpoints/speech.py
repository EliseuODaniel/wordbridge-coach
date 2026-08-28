"""Privacy-bounded local speech endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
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
from app.services.card_response_service import resolve_request_user_id
from app.services.card_submission_service import get_validated_card_or_404, resolve_presented_card
from app.services.chat_profile_service import load_cross_mode_learning_context
from app.services.competency_service import record_speech_observation
from app.services.db_session_service import (
    complete_read_transaction,
    configure_long_lived_session,
)
from app.services.vocabulary_progression import VocabularyProgressionService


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
    user_id: Annotated[str | None, Form()] = None,
    card_id: Annotated[str | None, Form()] = None,
    sentence_id: Annotated[str | None, Form()] = None,
    attempt_number: Annotated[int, Form(ge=1, le=20)] = 1,
    reference_plays: Annotated[int, Form(ge=0, le=20)] = 0,
    db: Session = Depends(get_db),
) -> SpeechAssessmentResponse:
    try:
        audio_bytes, content_type = await _read_bounded_audio(audio)
        presented_card = None
        resolved_user_id = None
        authoritative_expected = expected_text.strip()
        supplied_identity = any((user_id, card_id, sentence_id))
        if supplied_identity and not all((user_id, card_id, sentence_id)):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="user_id, card_id e sentence_id devem ser enviados juntos.",
            )
        if supplied_identity:
            configure_long_lived_session(db)
            resolved_user_id = resolve_request_user_id(db, user_id)
            scheduler_card = get_validated_card_or_404(db, card_id)
            presented_card = resolve_presented_card(db, scheduler_card, sentence_id)
            authoritative_expected = presented_card.sentence.text.replace(
                "___",
                presented_card.sentence.word.text,
                1,
            ).strip()
            if authoritative_expected.casefold() != expected_text.strip().casefold():
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="A frase esperada não corresponde ao exercício selecionado.",
                )
            complete_read_transaction(db)

        assessment = await speech_service.assess(
            audio_bytes=audio_bytes,
            content_type=content_type,
            language=_validate_language(language),
            expected_text=authoritative_expected,
        )
        focus_words = [word.expected for word in assessment.words if word.status != "matched"]
        if assessment.clarity == "clear":
            adaptive_action = "advance"
        elif attempt_number >= 3:
            adaptive_action = "review_later"
        else:
            adaptive_action = "retry_same"

        learning_context = None
        if presented_card is not None and resolved_user_id is not None:
            record_speech_observation(
                db,
                user_id=resolved_user_id,
                card=presented_card,
                assessment=assessment,
                attempt_number=attempt_number,
                reference_plays=reference_plays,
            )
            if assessment.clarity == "clear":
                VocabularyProgressionService(db).update_contiguous_mastered_rank(
                    resolved_user_id,
                    int(presented_card.sentence.word.frequency_rank or 0),
                )
            db.commit()
            learning_context = load_cross_mode_learning_context(
                db,
                resolved_user_id,
                mode="speaking",
            )

        return assessment.model_copy(update={
            "adaptive_action": adaptive_action,
            "focus_words": focus_words,
            "attempt_number": attempt_number,
            "learning_context": learning_context,
        })
    except HTTPException:
        db.rollback()
        raise
    except ValueError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A frase esperada precisa conter ao menos uma palavra.",
        ) from error
    except SpeechServiceUnavailable as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="A transcrição local não está disponível. Ative o perfil speech.",
        ) from error
    finally:
        await audio.close()
