//! WordBridge Coach v2 single-binary server library.
//!
//! Exposes the Axum HTTP API router, embedded SPA asset handler, MCP JSON-RPC 2.0
//! server (stdio + Streamable HTTP), Adro Diamond AI Gateway, in-memory metrics,
//! and OpenAPI 3.1 exporter.

pub mod ai_gateway;
pub mod assets;
pub mod error;
pub mod http;
pub mod mcp;
pub mod metrics;
pub mod openapi;
pub mod state;

use std::net::IpAddr;

/// Returns `true` if `host` resolves syntactically to a loopback address
/// (`127.0.0.1`, `::1`, `localhost`, or any `127.x.x.x`).
pub fn is_loopback_host(host: &str) -> bool {
    let trimmed = host.trim().trim_matches(|c| c == '[' || c == ']');
    if trimmed.eq_ignore_ascii_case("localhost") {
        return true;
    }
    if let Ok(ip) = trimmed.parse::<IpAddr>() {
        return ip.is_loopback();
    }
    false
}

/// Fail-closed startup guard: non-loopback bind hosts MUST provide a non-empty auth token.
pub fn validate_bind_security(host: &str, auth_token: Option<&str>) -> Result<(), String> {
    if is_loopback_host(host) {
        return Ok(());
    }
    let has_token = auth_token.map(|t| !t.trim().is_empty()).unwrap_or(false);
    if !has_token {
        return Err(format!(
            "Refusing to bind non-loopback host '{host}' without an explicit --auth-token or WORDBRIDGE_AUTH_TOKEN (fail-closed)."
        ));
    }
    Ok(())
}
