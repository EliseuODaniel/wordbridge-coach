//! AI Coach Assistant threads, turns (Adro Diamond AI Gateway), and proposal approval/rejection.

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};
use wb_core::pedagogy::Strand;
use wb_storage::assistant::{
    append_message, approve_proposal, create_proposal, create_thread, delete_thread,
    get_thread_detail, list_threads, reject_proposal, AppendMessageInput, CreateProposalInput,
    CreateThreadInput,
};
use wb_storage::profiles::resolve_profile_id;
use wb_storage::progress::get_today_summary;
use wb_storage::strands::log_strand_activity;

use crate::ai_gateway::{AiTurnRequest, AssistantCapabilities};
use crate::error::{ApiError, ApiResult};
use crate::state::AppState;

/// `GET /api/v1/assistant/capabilities`
pub async fn capabilities(State(state): State<AppState>) -> Json<AssistantCapabilities> {
    Json(state.ai.capabilities())
}

#[derive(Debug, Deserialize)]
pub struct ThreadsQuery {
    pub profile_id: Option<String>,
}

/// `GET /api/v1/assistant/threads`
pub async fn list(
    State(state): State<AppState>,
    Query(query): Query<ThreadsQuery>,
) -> ApiResult<Json<Value>> {
    let profile_id = resolve_profile_id(&state.db, query.profile_id.as_deref())?;
    let threads = list_threads(&state.db, &profile_id)?;
    Ok(Json(json!({ "threads": threads })))
}

#[derive(Debug, Deserialize)]
pub struct CreateThreadBody {
    pub profile_id: Option<String>,
    pub title: String,
    #[serde(default)]
    pub context: Value,
}

/// `POST /api/v1/assistant/threads`
pub async fn create(
    State(state): State<AppState>,
    Json(body): Json<CreateThreadBody>,
) -> ApiResult<impl IntoResponse> {
    let profile_id = resolve_profile_id(&state.db, body.profile_id.as_deref())?;
    let thread = create_thread(
        &state.db,
        CreateThreadInput {
            profile_id,
            title: body.title,
            context: body.context,
        },
    )?;
    Ok((StatusCode::CREATED, Json(json!({ "thread": thread }))))
}

/// `GET /api/v1/assistant/threads/{id}`
pub async fn detail(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<Json<Value>> {
    let detail = get_thread_detail(&state.db, &id)?;
    Ok(Json(serde_json::to_value(detail).unwrap_or_else(|_| json!({}))))
}

/// `DELETE /api/v1/assistant/threads/{id}`
pub async fn remove(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<Json<Value>> {
    let deleted = delete_thread(&state.db, &id)?;
    Ok(Json(json!({ "deleted": deleted, "id": id })))
}

#[derive(Debug, Deserialize)]
pub struct TurnBody {
    pub content: String,
    #[serde(default = "default_mode")]
    pub mode: String,
    pub provider: Option<String>,
    pub model: Option<String>,
    #[serde(default)]
    pub codex_agent: bool,
    #[serde(default = "default_attempt")]
    pub attempt: u32,
    pub expected_answer: Option<String>,
}

fn default_mode() -> String {
    "coach".to_string()
}

fn default_attempt() -> u32 {
    1
}

/// `POST /api/v1/assistant/threads/{id}/turn`
pub async fn turn(
    State(state): State<AppState>,
    Path(thread_id): Path<String>,
    Json(body): Json<TurnBody>,
) -> ApiResult<Json<Value>> {
    let trimmed = body.content.trim();
    if trimmed.is_empty() {
        return Err(ApiError::bad_request("Turn content must not be empty"));
    }

    let existing = get_thread_detail(&state.db, &thread_id)?;
    let profile_id = existing.thread.profile_id.clone();

    let user_message = append_message(
        &state.db,
        AppendMessageInput {
            thread_id: thread_id.clone(),
            role: "user".to_string(),
            content: trimmed.to_string(),
            visual_blocks: Vec::new(),
            tool_calls: Vec::new(),
            model: None,
            latency_ms: 0,
        },
    )?;

    let learner_context = match get_today_summary(&state.db, &profile_id) {
        Ok(today) => format!(
            "due_count={}, new_available={}, reviewed_today={}, streak_days={}, estimated_retention={:.2}",
            today.due_count,
            today.new_available,
            today.reviewed_today,
            today.streak_days,
            today.estimated_retention
        ),
        Err(_) => "new learner".to_string(),
    };

    let history: Vec<(String, String)> = existing
        .messages
        .iter()
        .rev()
        .take(8)
        .rev()
        .map(|m| (m.role.clone(), m.content.clone()))
        .collect();

    let mode_for_strand = body.mode.to_ascii_lowercase();
    let codex_agent = body.codex_agent || body.mode.eq_ignore_ascii_case("agent");
    let ai_resp = state
        .ai
        .run_turn(&AiTurnRequest {
            thread_id: thread_id.clone(),
            profile_id: profile_id.clone(),
            user_message: trimmed.to_string(),
            mode: body.mode,
            provider_override: body.provider,
            model_override: body.model,
            codex_agent,
            attempt: body.attempt,
            expected_answer: body.expected_answer,
            learner_context,
            history,
        })
        .await;

    if mode_for_strand == "conversation"
        || mode_for_strand == "mission_roleplay"
        || mode_for_strand.contains("roleplay")
        || mode_for_strand.contains("mission")
    {
        let word_count = trimmed.split_whitespace().count() as f64;
        let est_secs = (word_count * 1.8).clamp(20.0, 180.0);
        let _ = log_strand_activity(
            &state.db,
            &profile_id,
            Strand::MeaningOutput,
            est_secs,
            "mission_roleplay",
        );
    }

    let assistant_message = append_message(
        &state.db,
        AppendMessageInput {
            thread_id: thread_id.clone(),
            role: "assistant".to_string(),
            content: ai_resp.content,
            visual_blocks: ai_resp.visual_blocks,
            tool_calls: ai_resp.tool_calls,
            model: Some(ai_resp.model),
            latency_ms: ai_resp.latency_ms,
        },
    )?;

    let mut created_proposals = Vec::new();
    for p in ai_resp.proposals {
        if let Ok(saved) = create_proposal(
            &state.db,
            CreateProposalInput {
                thread_id: thread_id.clone(),
                message_id: Some(assistant_message.id.clone()),
                profile_id: profile_id.clone(),
                proposal_type: p.proposal_type,
                title: p.title,
                summary: p.summary,
                payload: p.payload,
            },
        ) {
            created_proposals.push(saved);
        }
    }

    Ok(Json(json!({
        "user_message": user_message,
        "assistant_message": assistant_message,
        "proposals": created_proposals,
        "harvestable_errors": ai_resp.harvestable_errors,
        "provider": ai_resp.provider,
        "socratic_valid": ai_resp.socratic_valid,
    })))
}

/// `POST /api/v1/assistant/proposals/{id}/approve`
pub async fn approve(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<Json<Value>> {
    let result = approve_proposal(&state.db, &id)?;
    Ok(Json(serde_json::to_value(result).unwrap_or_else(|_| json!({}))))
}

#[derive(Debug, Default, Deserialize)]
pub struct RejectBody {
    #[allow(dead_code)]
    pub reason: Option<String>,
}

/// `POST /api/v1/assistant/proposals/{id}/reject`
pub async fn reject(
    State(state): State<AppState>,
    Path(id): Path<String>,
    body: Option<Json<RejectBody>>,
) -> ApiResult<Json<Value>> {
    let _ = body;
    let result = reject_proposal(&state.db, &id)?;
    Ok(Json(serde_json::to_value(result).unwrap_or_else(|_| json!({}))))
}
