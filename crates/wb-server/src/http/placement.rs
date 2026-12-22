//! Adaptive IRT Placement (`POST /api/v1/placement/start`, `POST /api/v1/placement/answer`)
//! and Nation's Four Strands balance (`GET /api/v1/strands/balance`).

use axum::extract::{Query, State};
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};
use wb_core::pedagogy::FourStrandsBalance;
use wb_core::placement::PlacementState;
use wb_storage::placement::{
    answer_placement, start_placement, AnswerPlacementRequest, StartPlacementResponse,
};
use wb_storage::profiles::resolve_profile_id;
use wb_storage::strands::get_four_strands_balance;

use crate::error::ApiResult;
use crate::state::AppState;

#[derive(Debug, Default, Deserialize)]
pub struct StartPlacementBody {
    pub profile_id: Option<String>,
}

/// `POST /api/v1/placement/start`
pub async fn start(
    State(state): State<AppState>,
    body: Option<Json<StartPlacementBody>>,
) -> ApiResult<Json<StartPlacementResponse>> {
    let raw_profile = body.and_then(|Json(b)| b.profile_id);
    let profile_id = resolve_profile_id(&state.db, raw_profile.as_deref())?;
    let resp = start_placement(&state.db, &profile_id)?;
    Ok(Json(resp))
}

#[derive(Debug, Deserialize)]
pub struct AnswerPlacementBody {
    pub session_id: String,
    pub profile_id: Option<String>,
    pub probe_id: String,
    pub selected_option: String,
    #[allow(dead_code)]
    pub latency_ms: Option<i64>,
}

/// `POST /api/v1/placement/answer`
pub async fn answer(
    State(state): State<AppState>,
    Json(body): Json<AnswerPlacementBody>,
) -> ApiResult<Json<Value>> {
    // Frontend may omit `profile_id` on answer; look it up from `placement_sessions` first.
    let profile_id = match body.profile_id.as_deref().filter(|s| !s.trim().is_empty()) {
        Some(pid) => resolve_profile_id(&state.db, Some(pid))?,
        None => {
            let from_session: Option<String> = state.db.with_conn(|conn| {
                Ok(conn
                    .query_row(
                        "SELECT profile_id FROM placement_sessions WHERE id = ?1",
                        [&body.session_id],
                        |r| r.get(0),
                    )
                    .ok())
            })?;
            resolve_profile_id(&state.db, from_session.as_deref())?
        }
    };

    let res = answer_placement(
        &state.db,
        &AnswerPlacementRequest {
            session_id: body.session_id,
            profile_id,
            probe_id: body.probe_id,
            selected_option: body.selected_option,
        },
    )?;

    let estimated_cefr = res
        .summary
        .as_ref()
        .map(|s| s.estimated_cefr.clone())
        .unwrap_or_else(|| {
            let tmp = PlacementState {
                theta: res.theta,
                se: res.se,
                asked_ids: Vec::new(),
                answers: Vec::new(),
            };
            tmp.summarize_placement().estimated_cefr
        });

    Ok(Json(json!({
        "session_id": res.session_id,
        "correct": res.correct,
        "correct_option": res.correct_option,
        "explanation_pt": res.explanation_pt,
        "theta": res.theta,
        "se": res.se,
        "estimated_cefr": estimated_cefr,
        "question_number": res.question_number,
        "total_questions": res.total_questions,
        "completed": res.completed,
        "next_probe": res.next_probe,
        "summary": res.summary,
    })))
}

#[derive(Debug, Deserialize)]
pub struct StrandsBalanceQuery {
    pub profile_id: Option<String>,
    pub days: Option<u32>,
}

/// `GET /api/v1/strands/balance`
pub async fn strands_balance(
    State(state): State<AppState>,
    Query(query): Query<StrandsBalanceQuery>,
) -> ApiResult<Json<FourStrandsBalance>> {
    let profile_id = resolve_profile_id(&state.db, query.profile_id.as_deref())?;
    let days = query.days.unwrap_or(7).clamp(1, 365);
    let balance = get_four_strands_balance(&state.db, &profile_id, days)?;
    Ok(Json(balance))
}
