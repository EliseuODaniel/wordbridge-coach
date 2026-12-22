//! `GET /health` and `GET /api/v1/runtime/metrics`.

use axum::extract::State;
use axum::Json;
use serde_json::{json, Value};
use wb_storage::progress::get_runtime_db_metrics;

use crate::error::ApiResult;
use crate::state::AppState;

/// `GET /health`
pub async fn health(State(state): State<AppState>) -> ApiResult<Json<Value>> {
    let db_metrics = get_runtime_db_metrics(&state.db)?;
    Ok(Json(json!({
        "status": "ok",
        "version": env!("CARGO_PKG_VERSION"),
        "sqlite_version": wb_storage::sqlite_version(),
        "db_ready": true,
        "lexicon_count": db_metrics.lexicon_entries,
        "uptime_seconds": state.uptime_seconds(),
    })))
}

/// `GET /api/v1/runtime/metrics`
///
/// Includes DB counts, TTS cache stats, and in-memory HTTP route metrics
/// (route counts + p50/p95 buckets, zero PII/text/IDs).
pub async fn runtime_metrics(State(state): State<AppState>) -> ApiResult<Json<Value>> {
    let db_metrics = get_runtime_db_metrics(&state.db)?;
    let tts_stats = state.tts.cache().stats()?;
    let db_name = state
        .db
        .db_path()
        .and_then(|p| p.file_name())
        .and_then(|n| n.to_str())
        .unwrap_or(":memory:");

    Ok(Json(json!({
        "uptime_seconds": state.uptime_seconds(),
        "db_path": db_name,
        "db_size_bytes": db_metrics.db_size_bytes,
        "lexicon_entries": db_metrics.lexicon_entries,
        "total_profiles": db_metrics.total_profiles,
        "total_reviews": db_metrics.total_reviews,
        "tts_cache_entries": tts_stats.entries,
        "tts_cache_bytes": tts_stats.total_bytes,
        "memory_rss_bytes": Value::Null,
        "routes": state.metrics.snapshot(),
    })))
}
