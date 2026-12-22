//! WordBridge Coach v2 single-binary server (HTTP API + embedded SPA + MCP stdio).

use axum::{routing::get, Json, Router};
use clap::{Parser, Subcommand};
use rust_embed::Embed;
use serde_json::json;

#[derive(Embed)]
#[folder = "../../frontend/dist"]
struct FrontendAssets;

#[derive(Debug, Parser)]
#[command(name = "wb-server", version, about = "WordBridge Coach v2 local-first server")]
struct Cli {
    #[command(subcommand)]
    command: Option<Commands>,
}

#[derive(Debug, Subcommand)]
enum Commands {
    /// Start the HTTP API + embedded SPA server.
    Serve {
        #[arg(long, default_value = "127.0.0.1")]
        host: String,
        #[arg(long, default_value_t = 8000)]
        port: u16,
    },
    /// Run the MCP JSON-RPC 2.0 server over stdio.
    Mcp,
}

async fn health() -> Json<serde_json::Value> {
    Json(json!({
        "status": "ok",
        "version": env!("CARGO_PKG_VERSION"),
        "core_version": wb_core::CORE_VERSION,
        "storage_version": wb_storage::STORAGE_VERSION,
        "speech_version": wb_speech::SPEECH_VERSION,
        "sqlite_version": wb_storage::sqlite_version(),
        "embedded_index": FrontendAssets::get("index.html").is_some(),
    }))
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt::init();
    let cli = Cli::parse();

    match cli.command.unwrap_or(Commands::Serve {
        host: "127.0.0.1".to_string(),
        port: 8000,
    }) {
        Commands::Serve { host, port } => {
            let app = Router::new().route("/health", get(health));
            let addr = format!("{host}:{port}");
            let listener = tokio::net::TcpListener::bind(&addr)
                .await
                .expect("failed to bind TCP listener");
            tracing::info!("wb-server scaffold listening on http://{addr}");
            axum::serve(listener, app)
                .await
                .expect("server exited with error");
        }
        Commands::Mcp => {
            tracing::info!("wb-server MCP stdio stub (Phase C)");
        }
    }
}
