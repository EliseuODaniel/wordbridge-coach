//! Shared application state injected into Axum handlers.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

use wb_speech::{AsrEngine, TtsEngine};
use wb_storage::Database;

use crate::ai_gateway::AiGateway;
use crate::metrics::MetricsRegistry;

/// Shared, cheaply-clonable application state for `wb-server`.
#[derive(Clone)]
pub struct AppState {
    pub db: Database,
    pub tts: TtsEngine,
    pub asr: AsrEngine,
    pub ai: Arc<AiGateway>,
    pub metrics: Arc<MetricsRegistry>,
    pub started_at: Instant,
    pub auth_token: Option<String>,
    pub backups_dir: PathBuf,
    pub data_dir: PathBuf,
}

impl AppState {
    pub fn uptime_seconds(&self) -> u64 {
        self.started_at.elapsed().as_secs()
    }
}
