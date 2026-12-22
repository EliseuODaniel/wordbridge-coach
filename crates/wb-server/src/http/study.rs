//! FSRS-6 Study Loop (`GET /api/v1/study/next`, `POST /api/v1/study/answer`).

use axum::extract::{Query, State};
use axum::Json;
use serde::Deserialize;
use wb_storage::profiles::resolve_profile_id;
use wb_storage::study::{
    get_study_next, submit_answer, StudyMode, StudyNextRequest, StudyQueueResponse,
    SubmitAnswerRequest, SubmitAnswerResult,
};

use crate::error::ApiResult;
use crate::state::AppState;

#[derive(Debug, Deserialize)]
pub struct StudyNextQuery {
    pub profile_id: Option<String>,
    pub mode: Option<String>,
    pub mission_id: Option<String>,
    pub custom_session_id: Option<String>,
    pub last_sentence_id: Option<String>,
    pub limit: Option<usize>,
}

/// `GET /api/v1/study/next`
pub async fn next_items(
    State(state): State<AppState>,
    Query(query): Query<StudyNextQuery>,
) -> ApiResult<Json<StudyQueueResponse>> {
    let profile_id = resolve_profile_id(&state.db, query.profile_id.as_deref())?;
    let mode = query
        .mode
        .as_deref()
        .map(StudyMode::parse)
        .unwrap_or(StudyMode::Auto);
    let limit = query.limit.unwrap_or(1).clamp(1, 50);

    let resp = get_study_next(
        &state.db,
        &StudyNextRequest {
            profile_id,
            mode,
            mission_id: query.mission_id,
            custom_session_id: query.custom_session_id,
            last_sentence_id: query.last_sentence_id,
            limit,
        },
    )?;

    Ok(Json(resp))
}

#[derive(Debug, Deserialize)]
pub struct StudyAnswerBody {
    pub profile_id: Option<String>,
    pub card_id: String,
    #[serde(default = "default_answer_mode")]
    pub mode: String,
    pub response_text: Option<String>,
    pub rating: Option<i64>,
    #[serde(default)]
    pub latency_ms: i64,
    #[serde(default)]
    pub hints_used: i64,
    #[serde(default = "default_attempts")]
    pub attempts: i64,
}

fn default_answer_mode() -> String {
    "cloze".to_string()
}

fn default_attempts() -> i64 {
    1
}

/// `POST /api/v1/study/answer`
pub async fn answer(
    State(state): State<AppState>,
    Json(body): Json<StudyAnswerBody>,
) -> ApiResult<Json<SubmitAnswerResult>> {
    let profile_id = resolve_profile_id(&state.db, body.profile_id.as_deref())?;
    let res = submit_answer(
        &state.db,
        &SubmitAnswerRequest {
            profile_id,
            card_id: body.card_id,
            mode: body.mode,
            response_text: body.response_text,
            rating: body.rating,
            latency_ms: body.latency_ms,
            hints_used: body.hints_used,
            attempts: body.attempts,
        },
    )?;
    Ok(Json(res))
}
