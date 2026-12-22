//! Embedded SPA static asset serving via `rust-embed`.
//!
//! Serves `../../frontend/dist` with immutable cache headers on `/assets/*`
//! and SPA fallback to `index.html` for client-side routes.

use axum::body::Body;
use axum::http::{header, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use rust_embed::Embed;

use crate::error::ApiError;

#[derive(Embed)]
#[folder = "../../frontend/dist"]
pub struct FrontendAssets;

/// Fallback handler for embedded frontend assets and SPA routes.
pub async fn serve_spa(uri: Uri) -> Response {
    let path = uri.path();

    // Never swallow unmatched API or MCP routes into HTML.
    if path.starts_with("/api/") || path == "/api" || path == "/mcp" {
        return ApiError::not_found(format!("Route '{path}' not found")).into_response();
    }

    let trimmed = path.trim_start_matches('/');
    let requested = if trimmed.is_empty() {
        "index.html"
    } else {
        trimmed
    };

    if let Some(file) = FrontendAssets::get(requested) {
        let is_immutable_asset = requested.starts_with("assets/");
        return build_asset_response(requested, file.data.into_owned(), is_immutable_asset);
    }

    // If the request looked like a concrete static file (has an extension), return 404.
    if requested.contains('.') && !requested.ends_with(".html") {
        return (StatusCode::NOT_FOUND, "Asset not found").into_response();
    }

    // SPA client-side route fallback to index.html.
    match FrontendAssets::get("index.html") {
        Some(index) => build_asset_response("index.html", index.data.into_owned(), false),
        None => (
            StatusCode::NOT_FOUND,
            "Frontend bundle not built (missing frontend/dist/index.html)",
        )
            .into_response(),
    }
}

fn build_asset_response(path: &str, bytes: Vec<u8>, immutable: bool) -> Response {
    let mime = mime_guess::from_path(path).first_or_octet_stream();
    let cache_control = if immutable {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime.as_ref())
        .header(header::CACHE_CONTROL, cache_control)
        .body(Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}
