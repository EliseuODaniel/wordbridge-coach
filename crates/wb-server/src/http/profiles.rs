//! Profile CRUD, portable JSON export (`Cache-Control: no-store`), and verified SQLite backup.

use axum::extract::{Path, State};
use axum::http::{header, HeaderValue, StatusCode};
use axum::response::IntoResponse;
use axum::Json;
use chrono::Utc;
use serde_json::{json, Value};
use wb_storage::profiles::{
    create_profile, delete_profile, export_profile_json, get_profile, list_profiles,
    update_profile, CreateProfileInput, UpdateProfileInput,
};

use crate::error::ApiResult;
use crate::state::AppState;

/// `GET /api/v1/profiles`
pub async fn list(State(state): State<AppState>) -> ApiResult<Json<Value>> {
    let profiles = list_profiles(&state.db)?;
    Ok(Json(json!({ "profiles": profiles })))
}

/// `POST /api/v1/profiles`
pub async fn create(
    State(state): State<AppState>,
    Json(input): Json<CreateProfileInput>,
) -> ApiResult<impl IntoResponse> {
    let created = create_profile(&state.db, input)?;
    Ok((StatusCode::CREATED, Json(created)))
}

/// `PATCH /api/v1/profiles/{id}`
pub async fn update(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(input): Json<UpdateProfileInput>,
) -> ApiResult<Json<Value>> {
    let updated = update_profile(&state.db, &id, input)?;
    Ok(Json(serde_json::to_value(updated).unwrap_or_else(|_| json!({}))))
}

/// `DELETE /api/v1/profiles/{id}`
pub async fn remove(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<Json<Value>> {
    let deleted = delete_profile(&state.db, &id)?;
    Ok(Json(json!({ "deleted": deleted, "id": id })))
}

/// `GET /api/v1/profiles/{id}/export` (`Cache-Control: no-store`)
pub async fn export(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<impl IntoResponse> {
    let payload = export_profile_json(&state.db, &id)?;
    let mut headers = axum::http::HeaderMap::new();
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    Ok((StatusCode::OK, headers, Json(payload)))
}

/// `POST /api/v1/profiles/{id}/backup`
pub async fn backup(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<impl IntoResponse> {
    // Verify profile exists before creating a backup.
    let profile = get_profile(&state.db, &id)?;
    let stamp = Utc::now().format("%Y%m%dT%H%M%SZ");
    let safe_id: String = profile
        .id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    let filename = format!("wordbridge-{safe_id}-{stamp}.db");
    let dest = state.backups_dir.join(&filename);
    let receipt = state.db.backup_to(&dest)?;

    Ok((
        StatusCode::CREATED,
        Json(json!({
            "profile_id": profile.id,
            "backup_path": format!("backups/{filename}"),
            "size_bytes": receipt.size_bytes,
            "integrity_ok": receipt.integrity_ok,
            "created_at": receipt.created_at,
        })),
    ))
}
