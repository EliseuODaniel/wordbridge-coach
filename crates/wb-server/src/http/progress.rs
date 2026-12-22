//! Today dashboard, Progress analytics, and Missions catalog endpoints.

use axum::extract::{Query, State};
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};
use wb_storage::profiles::resolve_profile_id;
use wb_storage::progress::{
    get_progress_report, get_today_summary, list_missions, ProgressReport, TodaySummary,
};

use crate::error::ApiResult;
use crate::state::AppState;

#[derive(Debug, Deserialize)]
pub struct ProfileQuery {
    pub profile_id: Option<String>,
}

/// `GET /api/v1/today`
pub async fn today(
    State(state): State<AppState>,
    Query(query): Query<ProfileQuery>,
) -> ApiResult<Json<TodaySummary>> {
    let profile_id = resolve_profile_id(&state.db, query.profile_id.as_deref())?;
    let summary = get_today_summary(&state.db, &profile_id)?;
    Ok(Json(summary))
}

#[derive(Debug, Deserialize)]
pub struct ProgressQuery {
    pub profile_id: Option<String>,
    pub days: Option<i64>,
}

/// `GET /api/v1/progress`
pub async fn progress(
    State(state): State<AppState>,
    Query(query): Query<ProgressQuery>,
) -> ApiResult<Json<ProgressReport>> {
    let profile_id = resolve_profile_id(&state.db, query.profile_id.as_deref())?;
    let days = query.days.unwrap_or(30).clamp(1, 365);
    let report = get_progress_report(&state.db, &profile_id, days)?;
    Ok(Json(report))
}

#[derive(Debug, Deserialize)]
pub struct MissionsQuery {
    pub profile_id: Option<String>,
    pub cefr_level: Option<String>,
    pub domain: Option<String>,
}

/// `GET /api/v1/missions`
pub async fn missions(
    State(state): State<AppState>,
    Query(query): Query<MissionsQuery>,
) -> ApiResult<Json<Value>> {
    let profile_id = resolve_profile_id(&state.db, query.profile_id.as_deref())?;
    let list = list_missions(
        &state.db,
        &profile_id,
        query.cefr_level.as_deref(),
        query.domain.as_deref(),
    )?;

    let mapped: Vec<Value> = list
        .into_iter()
        .map(|m| {
            json!({
                "id": m.id,
                "slug": m.slug,
                "title": m.title,
                "description": m.description,
                "cefr_level": m.cefr_level,
                "domain": m.domain,
                "target_lemmas": m.target_lemmas,
                "is_custom": m.is_custom,
                "progress": {
                    "status": m.status,
                    "completed_steps": m.completed_steps,
                    "total_steps": m.total_steps,
                    "mastery_score": m.mastery_score,
                }
            })
        })
        .collect();

    Ok(Json(json!({ "missions": mapped })))
}
