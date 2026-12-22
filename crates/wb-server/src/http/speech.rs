//! Speech endpoints: capabilities, cached offline WAV TTS, and zero-retention ASR + TextPA.

use axum::body::Body;
use axum::extract::{Query, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use base64::Engine as _;
use serde::Deserialize;
use serde_json::{json, Value};
use wb_speech::{
    align_transcript, build_textpa_evidence, AcousticSummary, SpeechCapabilities,
};
use wb_storage::profiles::resolve_profile_id;
use wb_storage::progress::{save_speech_assessment, SaveSpeechAssessmentInput};

use crate::error::{ApiError, ApiResult};
use crate::state::AppState;

/// `GET /api/v1/speech/capabilities`
pub async fn capabilities(State(state): State<AppState>) -> Json<Value> {
    let caps = SpeechCapabilities::collect(&state.tts, &state.asr);
    Json(json!({
        "tts": {
            "available": caps.tts.tts_available,
            "tts_available": caps.tts.tts_available,
            "engine": caps.tts.engine,
            "available_languages": caps.tts.available_languages,
            "voices": caps.tts.voices,
            "browser_fallback": caps.tts.browser_fallback,
            "models_dir": caps.tts.models_dir,
        },
        "asr": {
            "available": caps.asr.available,
            "engine": caps.asr.engine,
            "binary_present": caps.asr.binary_present,
            "model_present": caps.asr.model_present,
            "phoneme_scoring": caps.asr.phoneme_scoring,
            "prosody_scoring": caps.asr.prosody_scoring,
            "stored": caps.asr.stored,
            "max_payload_bytes": caps.asr.max_payload_bytes,
            "max_duration_secs": caps.asr.max_duration_secs,
            "reason": caps.asr.reason,
        }
    }))
}

#[derive(Debug, Deserialize)]
pub struct TtsQuery {
    pub text: String,
    pub voice: Option<String>,
    pub lang: Option<String>,
    pub rate: Option<f32>,
}

/// `GET /api/v1/speech/tts?text=...&voice=...&rate=1.0`
pub async fn tts(
    State(state): State<AppState>,
    Query(query): Query<TtsQuery>,
) -> ApiResult<Response> {
    let lang = query.lang.as_deref().unwrap_or("en-US");
    let rate = query.rate.unwrap_or(1.0);
    let result = state
        .tts
        .synthesize_with_voice(&query.text, lang, rate, query.voice.as_deref())
        .await?;

    let response = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, result.content_type)
        .header("X-TTS-Engine", result.engine)
        .header("X-Cache", result.cache_status.as_header_value())
        .header(header::CACHE_CONTROL, "private, max-age=86400")
        .body(Body::from(result.audio_wav))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    Ok(response)
}

#[derive(Debug, Deserialize)]
pub struct SpeechAssessBody {
    pub profile_id: Option<String>,
    pub card_id: Option<String>,
    pub reference_text: String,
    pub audio_base64: Option<String>,
    pub audio_mime: Option<String>,
    pub transcript_override: Option<String>,
    pub duration_secs: Option<f32>,
    pub acoustic_summary: Option<AcousticSummary>,
}

/// `POST /api/v1/speech/assess`
///
/// Zero-retention ASR (raw audio bytes are never persisted) + deterministic word-level
/// alignment (`recognition_clarity` + `pronunciation_score`) + `TextPA` evidence.
pub async fn assess(
    State(state): State<AppState>,
    Json(body): Json<SpeechAssessBody>,
) -> ApiResult<Json<Value>> {
    if body.reference_text.trim().is_empty() {
        return Err(ApiError::bad_request("reference_text must not be empty"));
    }
    let profile_id = resolve_profile_id(&state.db, body.profile_id.as_deref())?;

    let (transcript, engine) = if let Some(override_txt) = body
        .transcript_override
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        (override_txt.to_string(), "transcript_override".to_string())
    } else if let Some(b64) = body
        .audio_base64
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let raw_bytes = base64::engine::general_purpose::STANDARD
            .decode(b64)
            .map_err(|_| ApiError::bad_request("Invalid base64 audio payload"))?;
        let mime = body.audio_mime.as_deref().unwrap_or("audio/webm");
        let transcription = state
            .asr
            .transcribe(mime, &raw_bytes, "en", body.duration_secs)
            .await?;
        (transcription.transcript, transcription.engine)
    } else {
        return Err(ApiError::bad_request(
            "Provide either 'transcript_override' or 'audio_base64'",
        ));
    };

    let alignment = align_transcript(&body.reference_text, &transcript);
    let textpa = build_textpa_evidence(
        &body.reference_text,
        &transcript,
        &alignment,
        body.acoustic_summary.as_ref(),
    );

    let duration_ms = body
        .duration_secs
        .or_else(|| body.acoustic_summary.as_ref().and_then(|a| a.duration_secs))
        .map(|s| (s * 1000.0).round() as i64)
        .unwrap_or(0);

    let feedback_json =
        serde_json::to_string(&alignment.word_diffs).unwrap_or_else(|_| "[]".to_string());

    let assessment_id = save_speech_assessment(
        &state.db,
        SaveSpeechAssessmentInput {
            profile_id,
            card_id: body.card_id,
            reference_text: body.reference_text.clone(),
            transcript: transcript.clone(),
            wer: f64::from(alignment.wer),
            cer: f64::from(alignment.cer),
            pronunciation_score: f64::from(alignment.pronunciation_score),
            phoneme_feedback_json: feedback_json,
            engine: engine.clone(),
            duration_ms,
        },
    )?;

    Ok(Json(json!({
        "assessment_id": assessment_id,
        "reference_text": body.reference_text,
        "transcript": transcript,
        "engine": engine,
        "wer": alignment.wer,
        "cer": alignment.cer,
        "pronunciation_score": alignment.pronunciation_score,
        "recognition_clarity": alignment.pronunciation_score,
        "word_diffs": alignment.word_diffs,
        "stored": false,
        "phoneme_scoring": false,
        "textpa_evidence": textpa,
    })))
}
