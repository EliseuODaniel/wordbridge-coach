//! WordBridge Coach v2 single-binary entrypoint (`wordbridge.exe`).
//!
//! Subcommands:
//! - `serve`: HTTP API + embedded SPA + loopback Streamable HTTP `/mcp`
//! - `mcp`: stdio MCP JSON-RPC 2.0 server (logs strictly to stderr)
//! - `seed`: idempotent content pack & starter seeding
//! - `backup`: verified online `VACUUM INTO` + `PRAGMA integrity_check == ok`
//! - `setup-audio`: offline Piper / whisper.cpp / Windows SAPI check report
//! - `export-openapi`: OpenAPI 3.1 JSON exporter

use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Instant;

use clap::{Parser, Subcommand};
use wb_speech::setup::default_app_data_root;
use wb_speech::{AsrEngine, AudioSetupPlan, TtsEngine};
use wb_storage::progress::get_runtime_db_metrics;
use wb_storage::{seed_from_dir, Database};

use wb_server::ai_gateway::{AiGateway, AiGatewayConfig};
use wb_server::http::build_router;
use wb_server::mcp::McpServer;
use wb_server::metrics::MetricsRegistry;
use wb_server::openapi::build_openapi_spec;
use wb_server::state::AppState;
use wb_server::validate_bind_security;

#[derive(Debug, Parser)]
#[command(
    name = "wordbridge",
    version,
    about = "WordBridge Coach v2 local-first English learning server & MCP runtime"
)]
struct Cli {
    #[command(subcommand)]
    command: Option<Commands>,
}

#[derive(Debug, Subcommand)]
enum Commands {
    /// Start the HTTP API, embedded SPA, and loopback Streamable HTTP MCP server.
    Serve {
        #[arg(long, default_value = "127.0.0.1")]
        host: String,
        #[arg(long, default_value_t = 3007)]
        port: u16,
        #[arg(long)]
        data_dir: Option<PathBuf>,
        #[arg(long)]
        db: Option<PathBuf>,
        #[arg(long)]
        auth_token: Option<String>,
    },
    /// Run the MCP JSON-RPC 2.0 server over stdio (for Antigravity / Codex / Claude Code / Orca).
    Mcp {
        #[arg(long)]
        data_dir: Option<PathBuf>,
        #[arg(long)]
        db: Option<PathBuf>,
    },
    /// Seed SQLite idempotently from the verified data directory.
    Seed {
        #[arg(long)]
        data_dir: Option<PathBuf>,
        #[arg(long)]
        db: Option<PathBuf>,
    },
    /// Create a verified online SQLite backup (`VACUUM INTO` + `PRAGMA integrity_check == ok`).
    Backup {
        #[arg(long)]
        db: Option<PathBuf>,
        #[arg(long)]
        output: PathBuf,
    },
    /// Inspect offline audio binaries/models (Piper, whisper.cpp, Windows SAPI).
    SetupAudio {
        #[arg(long, default_value_t = false)]
        check: bool,
        #[arg(long, default_value_t = false)]
        json: bool,
    },
    /// Export or check the OpenAPI 3.1 JSON specification.
    ExportOpenapi {
        #[arg(long, default_value_t = false)]
        check: bool,
        #[arg(long)]
        output: Option<PathBuf>,
    },
}

#[tokio::main]
async fn main() -> ExitCode {
    let cli = Cli::parse();
    let command = cli.command.unwrap_or(Commands::Serve {
        host: "127.0.0.1".to_string(),
        port: 3007,
        data_dir: None,
        db: None,
        auth_token: None,
    });

    // Always write tracing logs to stderr so `wordbridge mcp` stdout stays 100% pure JSON-RPC.
    tracing_subscriber::fmt()
        .with_writer(std::io::stderr)
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();

    match run(command).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(msg) => {
            eprintln!("error: {msg}");
            ExitCode::FAILURE
        }
    }
}

async fn run(command: Commands) -> Result<(), String> {
    match command {
        Commands::Serve {
            host,
            port,
            data_dir,
            db,
            auth_token,
        } => {
            let effective_token = auth_token
                .or_else(|| std::env::var("WORDBRIDGE_AUTH_TOKEN").ok())
                .map(|t| t.trim().to_string())
                .filter(|t| !t.is_empty());

            // Fail-closed security check before opening sockets or DB.
            validate_bind_security(&host, effective_token.as_deref())?;

            let app_root = default_app_data_root();
            let db_path = db.unwrap_or_else(|| app_root.join("wordbridge.db"));
            let data_dir = resolve_data_dir(data_dir);
            let backups_dir = db_path
                .parent()
                .unwrap_or_else(|| Path::new("."))
                .join("backups");

            let database = Database::open(&db_path).map_err(|e| format!("DB open failed: {e}"))?;
            auto_seed_if_empty(&database, &data_dir)?;

            let tts = TtsEngine::auto_detect().map_err(|e| format!("TTS init failed: {e}"))?;
            let asr = AsrEngine::auto_detect();
            let ai_cfg = AiGatewayConfig::auto_detect(&app_root, Some(db_path.clone()));
            let ai = Arc::new(AiGateway::new(ai_cfg));

            let state = AppState {
                db: database,
                tts,
                asr,
                ai,
                metrics: Arc::new(MetricsRegistry::new()),
                started_at: Instant::now(),
                auth_token: effective_token,
                backups_dir,
                data_dir,
            };

            let app = build_router(state);
            let addr = format!("{host}:{port}");
            let listener = tokio::net::TcpListener::bind(&addr)
                .await
                .map_err(|e| format!("Failed to bind {addr}: {e}"))?;
            tracing::info!("WordBridge Coach v2 listening on http://{addr}");

            axum::serve(listener, app)
                .with_graceful_shutdown(shutdown_signal())
                .await
                .map_err(|e| format!("Server error: {e}"))?;
            Ok(())
        }
        Commands::Mcp { data_dir, db } => {
            let app_root = default_app_data_root();
            let db_path = db.unwrap_or_else(|| app_root.join("wordbridge.db"));
            let data_dir = resolve_data_dir(data_dir);
            let database = Database::open(&db_path).map_err(|e| format!("DB open failed: {e}"))?;
            auto_seed_if_empty(&database, &data_dir)?;

            let ai = Arc::new(AiGateway::new(AiGatewayConfig::auto_detect(
                &app_root,
                Some(db_path.clone()),
            )));
            let server = McpServer::with_ai(database, ai, false);
            server
                .run_stdio()
                .await
                .map_err(|e| format!("MCP stdio error: {e}"))
        }
        Commands::Seed { data_dir, db } => {
            let app_root = default_app_data_root();
            let db_path = db.unwrap_or_else(|| app_root.join("wordbridge.db"));
            let data_dir = resolve_data_dir(data_dir);
            let database = Database::open(&db_path).map_err(|e| format!("DB open failed: {e}"))?;
            let report = seed_from_dir(&database, &data_dir)
                .map_err(|e| format!("Seeding failed: {e}"))?;
            let pretty =
                serde_json::to_string_pretty(&report).map_err(|e| format!("JSON error: {e}"))?;
            println!("{pretty}");
            Ok(())
        }
        Commands::Backup { db, output } => {
            let app_root = default_app_data_root();
            let db_path = db.unwrap_or_else(|| app_root.join("wordbridge.db"));
            let database = Database::open(&db_path).map_err(|e| format!("DB open failed: {e}"))?;
            let receipt = database
                .backup_to(&output)
                .map_err(|e| format!("Backup failed: {e}"))?;
            let pretty =
                serde_json::to_string_pretty(&receipt).map_err(|e| format!("JSON error: {e}"))?;
            println!("{pretty}");
            Ok(())
        }
        Commands::SetupAudio { check: _, json } => {
            let plan = AudioSetupPlan::detect();
            if json {
                let pretty = plan
                    .to_json_pretty()
                    .map_err(|e| format!("JSON error: {e}"))?;
                println!("{pretty}");
            } else {
                print!("{}", plan.format_check_report());
            }
            Ok(())
        }
        Commands::ExportOpenapi { check, output } => {
            let spec = build_openapi_spec();
            let pretty =
                serde_json::to_string_pretty(&spec).map_err(|e| format!("JSON error: {e}"))?;
            if let Some(out_path) = output {
                if check {
                    let existing = std::fs::read_to_string(&out_path)
                        .map_err(|e| format!("Cannot read {}: {e}", out_path.display()))?;
                    if existing.trim() != pretty.trim() {
                        return Err(format!(
                            "OpenAPI spec drift detected at {}",
                            out_path.display()
                        ));
                    }
                    println!("OpenAPI spec OK: {}", out_path.display());
                } else {
                    if let Some(parent) = out_path.parent() {
                        if !parent.as_os_str().is_empty() {
                            std::fs::create_dir_all(parent)
                                .map_err(|e| format!("Create dir failed: {e}"))?;
                        }
                    }
                    std::fs::write(&out_path, format!("{pretty}\n"))
                        .map_err(|e| format!("Write failed: {e}"))?;
                    println!("Exported OpenAPI 3.1 spec to {}", out_path.display());
                }
            } else {
                println!("{pretty}");
            }
            Ok(())
        }
    }
}

fn resolve_data_dir(explicit: Option<PathBuf>) -> PathBuf {
    if let Some(dir) = explicit {
        return dir;
    }
    if let Ok(env_dir) = std::env::var("WORDBRIDGE_DATA_DIR") {
        let p = PathBuf::from(env_dir);
        if p.is_dir() {
            return p;
        }
    }
    let cwd_data = PathBuf::from("data");
    if cwd_data.is_dir() {
        return cwd_data;
    }
    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors().take(5) {
            let candidate = ancestor.join("data");
            if candidate.is_dir() {
                return candidate;
            }
        }
    }
    cwd_data
}

fn auto_seed_if_empty(db: &Database, data_dir: &Path) -> Result<(), String> {
    let metrics = get_runtime_db_metrics(db).map_err(|e| format!("DB metrics error: {e}"))?;
    if metrics.lexicon_entries == 0 && data_dir.is_dir() {
        tracing::info!("Empty lexicon detected; auto-seeding from {}", data_dir.display());
        seed_from_dir(db, data_dir).map_err(|e| format!("Auto-seed failed: {e}"))?;
    }
    Ok(())
}

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
    tracing::info!("Shutdown signal received, stopping gracefully");
}
