//! Axum 0.8 router assembly, loopback-only CORS, optional Bearer auth, metrics middleware,
//! and Streamable HTTP `/mcp` endpoint.

pub mod assistant;
pub mod health;
pub mod placement;
pub mod profiles;
pub mod progress;
pub mod readings;
pub mod speech;
pub mod study;

use std::time::Instant;

use axum::extract::{Request, State};
use axum::http::{header, HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, patch, post};
use axum::{Json, Router};
use tower_http::cors::{AllowOrigin, CorsLayer};

use crate::assets;
use crate::error::ApiError;
use crate::mcp::{JsonRpcRequest, McpServer};
use crate::state::AppState;

/// Builds the complete Axum 0.8 router for WordBridge Coach v2.
pub fn build_router(state: AppState) -> Router {
    let api_router = Router::new()
        .route("/api/v1/runtime/metrics", get(health::runtime_metrics))
        .route("/api/v1/today", get(progress::today))
        .route("/api/v1/progress", get(progress::progress))
        .route("/api/v1/missions", get(progress::missions))
        .route("/api/v1/placement/start", post(placement::start))
        .route("/api/v1/placement/answer", post(placement::answer))
        .route("/api/v1/strands/balance", get(placement::strands_balance))
        .route(
            "/api/v1/profiles",
            get(profiles::list).post(profiles::create),
        )
        .route(
            "/api/v1/profiles/{id}",
            patch(profiles::update).delete(profiles::remove),
        )
        .route("/api/v1/profiles/{id}/export", get(profiles::export))
        .route("/api/v1/profiles/{id}/backup", post(profiles::backup))
        .route("/api/v1/study/next", get(study::next_items))
        .route("/api/v1/study/answer", post(study::answer))
        .route(
            "/api/v1/study/contrastive-drills",
            get(study::contrastive_drills),
        )
        .route("/api/v1/study/fluency-sprint", get(study::fluency_sprint))
        .route("/api/v1/study/harvest-error", post(study::harvest_error))
        .route(
            "/api/v1/readings",
            get(readings::list).post(readings::create),
        )
        .route(
            "/api/v1/readings/generate-i-plus-1",
            post(readings::generate_i_plus_1),
        )
        .route("/api/v1/readings/{id}/analyze", get(readings::analyze))
        .route("/api/v1/readings/{id}/mine", post(readings::mine))
        .route("/api/v1/speech/capabilities", get(speech::capabilities))
        .route("/api/v1/speech/tts", get(speech::tts))
        .route("/api/v1/speech/assess", post(speech::assess))
        .route(
            "/api/v1/speech/shadowing-queue",
            get(speech::shadowing_queue),
        )
        .route("/api/v1/speech/fluency-432", post(speech::fluency_432))
        .route(
            "/api/v1/assistant/capabilities",
            get(assistant::capabilities),
        )
        .route(
            "/api/v1/assistant/threads",
            get(assistant::list).post(assistant::create),
        )
        .route(
            "/api/v1/assistant/threads/{id}",
            get(assistant::detail).delete(assistant::remove),
        )
        .route(
            "/api/v1/assistant/threads/{id}/turn",
            post(assistant::turn),
        )
        .route(
            "/api/v1/assistant/proposals/{id}/approve",
            post(assistant::approve),
        )
        .route(
            "/api/v1/assistant/proposals/{id}/reject",
            post(assistant::reject),
        )
        .route("/mcp", post(mcp_http_handler))
        .route_layer(middleware::from_fn_with_state(
            state.clone(),
            bearer_auth_middleware,
        ));

    let cors = loopback_cors_layer();

    Router::new()
        .route("/health", get(health::health))
        .merge(api_router)
        .fallback(assets::serve_spa)
        .layer(middleware::from_fn_with_state(
            state.clone(),
            metrics_middleware,
        ))
        .layer(cors)
        .with_state(state)
}

/// Loopback-only CORS Origin allowlist (NO wildcard `*`).
pub fn loopback_cors_layer() -> CorsLayer {
    CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(|origin: &HeaderValue, _| {
            origin
                .to_str()
                .map(is_allowed_loopback_origin)
                .unwrap_or(false)
        }))
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([header::CONTENT_TYPE, header::AUTHORIZATION, header::ACCEPT])
}

/// Returns `true` only for `http://localhost[:port]`, `http://127.0.0.1[:port]`,
/// or `http://[::1][:port]`.
pub fn is_allowed_loopback_origin(origin: &str) -> bool {
    let trimmed = origin.trim();
    let Some(rest) = trimmed
        .strip_prefix("http://")
        .or_else(|| trimmed.strip_prefix("https://"))
    else {
        return false;
    };
    if rest.contains('/') || rest.contains('@') {
        return false;
    }
    if let Some(after_v6) = rest.strip_prefix("[::1]") {
        return after_v6.is_empty()
            || after_v6
                .strip_prefix(':')
                .is_some_and(|p| p.parse::<u16>().is_ok());
    }
    let (host, port) = match rest.split_once(':') {
        Some((h, p)) => (h, Some(p)),
        None => (rest, None),
    };
    let host_ok = host.eq_ignore_ascii_case("localhost") || host == "127.0.0.1";
    let port_ok = port.map(|p| p.parse::<u16>().is_ok()).unwrap_or(true);
    host_ok && port_ok
}

/// Constant-time Bearer token middleware when `state.auth_token` is configured.
async fn bearer_auth_middleware(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Response {
    let Some(expected) = state.auth_token.as_deref() else {
        return next.run(req).await;
    };
    let supplied = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::trim);

    match supplied {
        Some(tok) if constant_time_eq(tok.as_bytes(), expected.as_bytes()) => next.run(req).await,
        _ => ApiError::unauthorized("Valid Bearer token required").into_response(),
    }
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// In-memory HTTP route metrics middleware (normalized path, status, latency — zero PII).
async fn metrics_middleware(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Response {
    let path = req.uri().path().to_string();
    let started = Instant::now();
    let response = next.run(req).await;
    let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;
    state
        .metrics
        .record(&path, response.status().as_u16(), elapsed_ms);
    response
}

/// `POST /mcp` — Streamable HTTP MCP JSON-RPC 2.0 endpoint (loopback-only).
async fn mcp_http_handler(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Json(req): Json<JsonRpcRequest>,
) -> Response {
    // Reject non-loopback Host headers as defense-in-depth against DNS rebinding.
    if let Some(host) = headers.get(header::HOST).and_then(|h| h.to_str().ok()) {
        let host_only = host
            .strip_prefix("[::1]")
            .map(|_| "::1")
            .unwrap_or_else(|| host.split(':').next().unwrap_or(host));
        if !crate::is_loopback_host(host_only) {
            return ApiError::forbidden("MCP HTTP endpoint is restricted to loopback hosts")
                .into_response();
        }
    }

    let server = McpServer::with_ai(state.db.clone(), state.ai.clone(), false);
    match server.handle_request(req).await {
        Some(resp) => (StatusCode::OK, Json(resp)).into_response(),
        None => StatusCode::ACCEPTED.into_response(),
    }
}
