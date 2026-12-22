//! FSRS-6 Study Loop (`GET /api/v1/study/next`, `POST /api/v1/study/answer`),
//! PT-BR -> EN Contrastive Drills, Fluency Sprint, and Error Harvesting.

use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::Json;
use chrono::Utc;
use serde::Deserialize;
use serde_json::{json, Value};
use wb_core::contrastive::list_contrastive_drills;
use wb_storage::profiles::resolve_profile_id;
use wb_storage::study::{
    get_fluency_sprint_queue, get_study_next, harvest_error_card, submit_answer,
    HarvestErrorRequest, StudyMode, StudyNextRequest, StudyQueueResponse, SubmitAnswerRequest,
    SubmitAnswerResult,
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

#[derive(Debug, Deserialize)]
pub struct ContrastiveDrillsQuery {
    pub profile_id: Option<String>,
    pub limit: Option<usize>,
}

/// `GET /api/v1/study/contrastive-drills`
pub async fn contrastive_drills(
    State(state): State<AppState>,
    Query(query): Query<ContrastiveDrillsQuery>,
) -> ApiResult<Json<Value>> {
    let _profile_id = resolve_profile_id(&state.db, query.profile_id.as_deref())?;
    let limit = query.limit.unwrap_or(12).clamp(1, 32);
    let drills = list_contrastive_drills(limit);
    Ok(Json(json!({ "drills": drills })))
}

#[derive(Debug, Deserialize)]
pub struct FluencySprintQuery {
    pub profile_id: Option<String>,
    pub limit: Option<usize>,
}

/// `GET /api/v1/study/fluency-sprint`
pub async fn fluency_sprint(
    State(state): State<AppState>,
    Query(query): Query<FluencySprintQuery>,
) -> ApiResult<Json<Value>> {
    let profile_id = resolve_profile_id(&state.db, query.profile_id.as_deref())?;
    let limit = query.limit.unwrap_or(20).clamp(1, 50);
    let items = get_fluency_sprint_queue(&state.db, &profile_id, limit)?;
    Ok(Json(json!({
        "items": items,
        "target_seconds": 60,
    })))
}

#[derive(Debug, Deserialize)]
pub struct HarvestErrorBody {
    pub profile_id: Option<String>,
    #[serde(default)]
    pub wrong_text: String,
    pub natural_text: String,
    pub target_lemma: String,
    #[serde(default)]
    pub pt_br_gloss: String,
    #[serde(default)]
    pub explanation_pt: String,
    pub l1_category: Option<String>,
}

/// `POST /api/v1/study/harvest-error` (`201 Created`)
pub async fn harvest_error(
    State(state): State<AppState>,
    Json(body): Json<HarvestErrorBody>,
) -> ApiResult<impl IntoResponse> {
    let profile_id = resolve_profile_id(&state.db, body.profile_id.as_deref())?;
    let res = harvest_error_card(
        &state.db,
        &HarvestErrorRequest {
            profile_id,
            wrong_text: body.wrong_text,
            natural_text: body.natural_text,
            target_lemma: body.target_lemma,
            pt_br_gloss: body.pt_br_gloss,
            explanation_pt: body.explanation_pt,
            l1_category: body.l1_category,
        },
    )?;
    let due_at = Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
    Ok((
        StatusCode::CREATED,
        Json(json!({
            "card_id": res.card_id,
            "lexicon_entry_id": res.lexicon_entry_id,
            "sentence_id": res.sentence_id,
            "target_lemma": res.target_lemma,
            "natural_text": res.natural_text,
            "due_at": due_at,
        })),
    ))
}
