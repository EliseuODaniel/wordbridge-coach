//! Adro Diamond AI Gateway for WordBridge Coach v2 (zero local LLM).
//!
//! Supported providers:
//! - `agy` (default): Gemini via local Antigravity CLI (`agy.EXE`) with persisted
//!   `--conversation` mapping, env var scrubbing, and JSON stdout parsing.
//! - `codex`: ChatGPT via local `codex.exe` App Server (resolved per `adro_codex.py`),
//!   supporting `chat` (read-only ephemeral, `shell_tool=false`, MCP disabled) and
//!   `agent` (`shell_tool=false`, ONLY `wordbridge` MCP enabled with 12-tool allowlist).
//! - `api`: Opt-in direct HTTPS fallback via `GEMINI_API_KEY` / `OPENAI_API_KEY` /
//!   `OPENCODE_API_KEY` environment variables (never stored in SQLite or serialized).
//! - `mock`: Deterministic offline/test provider returning rich Socratic coaching,
//!   validated `wb-visual` blocks, mission roleplay turns, and proposal suggestions.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::Mutex as AsyncMutex;
use wb_core::policy::{
    redact_secrets, validate_socratic_response, validate_visual_block_json, SocraticMode,
};

/// Allowlisted WordBridge MCP tool names exposed to Codex Agent mode (14 tools in v2.1).
pub const WORDBRIDGE_MCP_TOOLS: &[&str] = &[
    "get_learner_snapshot",
    "get_due_queue",
    "get_weak_words",
    "get_skill_graph",
    "search_lexicon_fts",
    "get_calibration_report",
    "list_missions",
    "get_four_strands_balance",
    "build_custom_session",
    "create_study_mission",
    "import_reading_text",
    "generate_i_plus_1_story",
    "mine_sentence_card",
    "propose_sentence_variants",
];

/// System preamble injected on fresh WordBridge AI Coach sessions.
pub const WORDBRIDGE_SYSTEM_PREAMBLE: &str = "\
You are the WordBridge Coach v2.1 AI Tutor helping a Brazilian Portuguese (pt-BR) learner master English (EN). \
Respond concisely in clear pt-BR (with natural English examples and collocations). \
Format responses in clean Markdown (headings, **bold**, bullet lists, tables, > [!TIP] / > [!NOTE] callouts). \
PT-BR -> EN L1 Contrastive Analysis & Delayed-Feedback guidance: \
- Watch specifically for Brazilian Portuguese L1 transfer traps: false cognates (actually/currently, pretend/intend, push/pull, parents/relatives, lunch/snack), \
collocations (make vs do, take a decision -> make a decision, have 25 years -> be 25 years old), \
prepositions (depend on, interested in, married to, good at, listen to), \
syntax transfer (dummy 'it' in 'it is raining', double negatives, missing auxiliary 'do' in questions, 'people are'), \
and phonology watchouts (word-final epenthesis, TH /theta/, initial R vs H, dark L). \
- In conversation/roleplay mode, prioritize communicative flow: use gentle natural recasts and delayed feedback at the end of the turn rather than interrupting mid-thought. \
- When you spot a clear L1 mistake in the learner's English, you may optionally append a fenced ```wb-recast JSON array of objects \
[{\"wrong_text\":\"...\",\"natural_text\":\"...\",\"target_lemma\":\"...\",\"explanation_pt\":\"...\",\"l1_category\":\"false_cognate|collocation|preposition|syntax_transfer|phonology\"}] so the learner can turn it into an FSRS-6 card in one click. \
Pedagogical Socratic rules: \
1) In guided practice on try 1, NEVER reveal the exact target answer directly — give a focused clue or constraint instead. \
2) In conversation/roleplay mode, ask AT MOST ONE question per turn. \
3) Never claim phoneme-level pronunciation scoring; only reference honest ASR transcript alignment. \
4) Never expose passwords, API keys, or tokens. \
When metrics, step plans, word comparisons, or domain progress bars help the learner visually, you may attach a fenced ```wb-visual JSON block matching version 1: \
{\"version\":1,\"kind\":\"metrics\"|\"steps\"|\"comparison\"|\"bars\",\"title\":\"...\",...}. \
For state-changing suggestions (custom sessions, missions, readings, sentence variants), propose them clearly for user approval.";

/// Supported AI Gateway provider identifiers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AiProviderKind {
    Agy,
    Codex,
    Api,
    Mock,
}

impl AiProviderKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Agy => "agy",
            Self::Codex => "codex",
            Self::Api => "api",
            Self::Mock => "mock",
        }
    }

    pub fn parse(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "agy" | "antigravity" | "antigravity_cli" => Self::Agy,
            "codex" | "codex_chatgpt" | "codex-chatgpt" | "codex-agent" => Self::Codex,
            "api" | "https" | "direct_api" => Self::Api,
            "mock" | "deterministic" | "offline" => Self::Mock,
            _ => Self::Agy,
        }
    }
}

/// Capabilities payload for `GET /api/v1/assistant/capabilities`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssistantCapabilities {
    pub available: bool,
    pub provider: String,
    pub base_url: Option<String>,
    pub model: String,
    pub mcp_tools_enabled: bool,
    pub deterministic_fallback: bool,
    pub providers: ProvidersStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProvidersStatus {
    pub agy_available: bool,
    pub agy_model: String,
    pub agy_effort: String,
    pub codex_available: bool,
    pub codex_model: String,
    pub codex_effort: String,
    pub api_available: bool,
    pub mock_available: bool,
}

/// Proposed action parsed or generated during an AI Coach turn.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProposedAction {
    pub proposal_type: String,
    pub title: String,
    pub summary: String,
    pub payload: Value,
}

/// Input to an AI Coach turn.
#[derive(Debug, Clone)]
pub struct AiTurnRequest {
    pub thread_id: String,
    pub profile_id: String,
    pub user_message: String,
    pub mode: String,
    pub provider_override: Option<String>,
    pub model_override: Option<String>,
    pub codex_agent: bool,
    pub attempt: u32,
    pub expected_answer: Option<String>,
    pub learner_context: String,
    pub history: Vec<(String, String)>,
}

/// Flat harvestable L1 error DTO matching `frontend/src/types/contracts.ts` (`HarvestableError`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct HarvestableErrorDto {
    pub wrong_text: String,
    pub natural_text: String,
    pub target_lemma: String,
    pub explanation_pt: String,
    pub l1_category: String,
}

/// Target FSRS lemma + optional PT-BR gloss passed into `generate_i_plus_1_story`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoryTargetLemma {
    pub lemma: String,
    pub pt_br_gloss: String,
}

/// Request payload for `AiGateway::generate_i_plus_1_story`.
#[derive(Debug, Clone)]
pub struct GenerateStoryRequest {
    pub cefr_level: String,
    pub domain: String,
    pub topic: Option<String>,
    pub target_lemmas: Vec<StoryTargetLemma>,
    pub provider_override: Option<String>,
}

/// Generated `i+1` English story ready to persist into `reading_texts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GeneratedStory {
    pub title: String,
    pub cefr_level: String,
    pub domain: String,
    pub body: String,
    pub glossary: HashMap<String, String>,
    pub target_lemmas_used: Vec<String>,
    pub rationale_pt: String,
    pub provider: String,
}

/// Validated output of an AI Coach turn.
#[derive(Debug, Clone)]
pub struct AiTurnResponse {
    pub content: String,
    pub visual_blocks: Vec<Value>,
    pub tool_calls: Vec<Value>,
    pub proposals: Vec<ProposedAction>,
    pub harvestable_errors: Vec<HarvestableErrorDto>,
    pub provider: String,
    pub model: String,
    pub latency_ms: i64,
    pub socratic_valid: bool,
    pub socratic_violations: Vec<String>,
}

/// Runtime configuration for `AiGateway`.
#[derive(Debug, Clone)]
pub struct AiGatewayConfig {
    pub default_provider: AiProviderKind,
    pub agy_bin: Option<PathBuf>,
    pub agy_model: String,
    pub agy_effort: String,
    pub codex_bin: Option<PathBuf>,
    pub codex_model: String,
    pub codex_effort: String,
    pub workspace_dir: PathBuf,
    pub sessions_file: PathBuf,
    pub timeout_seconds: u64,
    pub wordbridge_bin: PathBuf,
    pub db_path: Option<PathBuf>,
}

impl AiGatewayConfig {
    /// Auto-detects local Adro Diamond binaries (`agy.EXE`, `codex.exe`) and env config.
    pub fn auto_detect(app_data_root: &Path, db_path: Option<PathBuf>) -> Self {
        let default_provider = std::env::var("WORDBRIDGE_AI_PROVIDER")
            .ok()
            .map(|v| AiProviderKind::parse(&v))
            .unwrap_or(AiProviderKind::Agy);

        let agy_bin = detect_agy_bin();
        let codex_bin = detect_codex_bin();
        let agy_model = std::env::var("WORDBRIDGE_AGY_MODEL")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "gemini-helium-low".to_string());
        let agy_effort = std::env::var("WORDBRIDGE_AGY_EFFORT")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "low".to_string());
        let codex_model = std::env::var("WORDBRIDGE_CODEX_MODEL")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "gpt-6-luna".to_string());
        let codex_effort = std::env::var("WORDBRIDGE_CODEX_EFFORT")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "low".to_string());

        let workspace_dir = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
        let sessions_file = app_data_root.join("agy-sessions.json");
        let wordbridge_bin =
            std::env::current_exe().unwrap_or_else(|_| PathBuf::from("wordbridge.exe"));

        Self {
            default_provider,
            agy_bin,
            agy_model,
            agy_effort,
            codex_bin,
            codex_model,
            codex_effort,
            workspace_dir,
            sessions_file,
            timeout_seconds: 120,
            wordbridge_bin,
            db_path,
        }
    }

    /// Deterministic offline configuration for unit/integration tests.
    pub fn mock_only(sessions_file: PathBuf) -> Self {
        Self {
            default_provider: AiProviderKind::Mock,
            agy_bin: None,
            agy_model: "mock-socratic-v2".to_string(),
            agy_effort: "low".to_string(),
            codex_bin: None,
            codex_model: "mock-codex".to_string(),
            codex_effort: "low".to_string(),
            workspace_dir: std::env::temp_dir(),
            sessions_file,
            timeout_seconds: 30,
            wordbridge_bin: PathBuf::from("wordbridge.exe"),
            db_path: None,
        }
    }
}

/// Thread-safe persistent mapping `thread_id -> agy conversation_id`.
#[derive(Debug)]
struct SessionStore {
    path: PathBuf,
    meta_lock: Mutex<()>,
    thread_locks: Mutex<HashMap<String, Arc<AsyncMutex<()>>>>,
}

impl SessionStore {
    fn new(path: PathBuf) -> Self {
        Self {
            path,
            meta_lock: Mutex::new(()),
            thread_locks: Mutex::new(HashMap::new()),
        }
    }

    fn lock_for(&self, thread_id: &str) -> Arc<AsyncMutex<()>> {
        let mut map = self
            .thread_locks
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        map.entry(thread_id.to_string())
            .or_insert_with(|| Arc::new(AsyncMutex::new(())))
            .clone()
    }

    fn get(&self, thread_id: &str) -> Option<String> {
        let _guard = self.meta_lock.lock().unwrap_or_else(|e| e.into_inner());
        let data = self.read_all_unlocked();
        data.get(thread_id).cloned()
    }

    fn set(&self, thread_id: &str, conv_id: &str) {
        let _guard = self.meta_lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut data = self.read_all_unlocked();
        data.insert(thread_id.to_string(), conv_id.to_string());
        if let Some(parent) = self.path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let tmp = self.path.with_extension("json.tmp");
        if let Ok(json_str) = serde_json::to_string_pretty(&data) {
            if std::fs::write(&tmp, json_str).is_ok() {
                let _ = std::fs::rename(&tmp, &self.path);
            }
        }
    }

    fn read_all_unlocked(&self) -> HashMap<String, String> {
        let Ok(raw) = std::fs::read_to_string(&self.path) else {
            return HashMap::new();
        };
        serde_json::from_str::<HashMap<String, String>>(&raw).unwrap_or_default()
    }
}

/// Main Adro Diamond AI Gateway.
pub struct AiGateway {
    config: AiGatewayConfig,
    sessions: SessionStore,
    http_client: reqwest::Client,
}

impl AiGateway {
    pub fn new(config: AiGatewayConfig) -> Self {
        let sessions = SessionStore::new(config.sessions_file.clone());
        let http_client = reqwest::Client::builder()
            .timeout(Duration::from_secs(config.timeout_seconds.min(120)))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            config,
            sessions,
            http_client,
        }
    }

    /// Honest runtime capabilities report (NEVER leaks API keys or tokens).
    pub fn capabilities(&self) -> AssistantCapabilities {
        let agy_available = self.config.agy_bin.as_ref().is_some_and(|p| p.is_file());
        let codex_available = self.config.codex_bin.as_ref().is_some_and(|p| p.is_file());
        let api_available = detect_api_provider().is_some();

        let active_provider = match self.config.default_provider {
            AiProviderKind::Agy if agy_available => AiProviderKind::Agy,
            AiProviderKind::Codex if codex_available => AiProviderKind::Codex,
            AiProviderKind::Api if api_available => AiProviderKind::Api,
            AiProviderKind::Mock => AiProviderKind::Mock,
            _ if agy_available => AiProviderKind::Agy,
            _ if codex_available => AiProviderKind::Codex,
            _ if api_available => AiProviderKind::Api,
            _ => AiProviderKind::Mock,
        };

        let model = match active_provider {
            AiProviderKind::Agy => self.config.agy_model.clone(),
            AiProviderKind::Codex => self.config.codex_model.clone(),
            AiProviderKind::Api => detect_api_provider()
                .map(|(_, model, _)| model)
                .unwrap_or_else(|| "api-default".to_string()),
            AiProviderKind::Mock => "wordbridge-socratic-mock-v2".to_string(),
        };

        AssistantCapabilities {
            available: true,
            provider: active_provider.as_str().to_string(),
            base_url: None,
            model,
            mcp_tools_enabled: true,
            deterministic_fallback: true,
            providers: ProvidersStatus {
                agy_available,
                agy_model: self.config.agy_model.clone(),
                agy_effort: self.config.agy_effort.clone(),
                codex_available,
                codex_model: self.config.codex_model.clone(),
                codex_effort: self.config.codex_effort.clone(),
                api_available,
                mock_available: true,
            },
        }
    }

    /// Executes a single AI Coach turn with provider routing, secret redaction,
    /// `wb-visual` JSON schema validation, and Socratic supervisor validation.
    pub async fn run_turn(&self, req: &AiTurnRequest) -> AiTurnResponse {
        let started = Instant::now();
        let requested_provider = req
            .provider_override
            .as_deref()
            .map(AiProviderKind::parse)
            .unwrap_or(self.config.default_provider);

        let raw_result = match requested_provider {
            AiProviderKind::Mock => Ok(self.run_mock(req)),
            AiProviderKind::Agy => match self.run_agy(req).await {
                Ok(res) => Ok(res),
                Err(err) => {
                    tracing::warn!("agy provider failed ({err}); trying codex cloud failover");
                    if self.config.codex_bin.as_ref().is_some_and(|p| p.is_file()) {
                        match self.run_codex(req).await {
                            Ok(res) => Ok(res),
                            Err(codex_err) => {
                                tracing::warn!(
                                    "codex failover also failed ({codex_err}); falling back to deterministic mock"
                                );
                                Ok(self.run_mock(req))
                            }
                        }
                    } else {
                        Ok(self.run_mock(req))
                    }
                }
            },
            AiProviderKind::Codex => match self.run_codex(req).await {
                Ok(res) => Ok(res),
                Err(err) => {
                    tracing::warn!("codex provider failed ({err}); trying agy cloud failover");
                    if self.config.agy_bin.as_ref().is_some_and(|p| p.is_file()) {
                        match self.run_agy(req).await {
                            Ok(res) => Ok(res),
                            Err(agy_err) => {
                                tracing::warn!(
                                    "agy failover also failed ({agy_err}); falling back to deterministic mock"
                                );
                                Ok(self.run_mock(req))
                            }
                        }
                    } else {
                        Ok(self.run_mock(req))
                    }
                }
            },
            AiProviderKind::Api => match self.run_api(req).await {
                Ok(res) => Ok(res),
                Err(err) => {
                    tracing::warn!("api provider failed ({err}); falling back to deterministic mock");
                    Ok(self.run_mock(req))
                }
            },
        };

        let mut resp = raw_result.unwrap_or_else(|_: String| self.run_mock(req));
        resp.latency_ms = started.elapsed().as_millis() as i64;

        // 1. Scrub any accidental secret patterns from assistant text.
        resp.content = redact_secrets(&resp.content);

        // 2. Extract and validate fenced ```wb-visual JSON blocks via wb_core::policy.
        let extracted = extract_and_validate_visual_blocks(&resp.content);
        for block in extracted {
            if !resp.visual_blocks.contains(&block) {
                resp.visual_blocks.push(block);
            }
        }
        // Re-validate any pre-attached visual blocks as well.
        resp.visual_blocks.retain(|b| {
            serde_json::to_string(b)
                .ok()
                .and_then(|s| validate_visual_block_json(&s).ok())
                .is_some()
        });

        // 3. Enforce Socratic supervisor rules via wb_core::policy.
        let socratic_mode = parse_socratic_mode(&req.mode);
        let validation = validate_socratic_response(
            &resp.content,
            socratic_mode,
            req.attempt,
            req.expected_answer.as_deref(),
        );
        if !validation.valid {
            if socratic_mode == SocraticMode::GuidedPractice && req.attempt <= 1 {
                if let Some(expected) = req.expected_answer.as_deref().filter(|s| !s.trim().is_empty()) {
                    let pattern = format!(r"(?i)\b{}\b", regex::escape(expected.trim()));
                    if let Ok(re) = Regex::new(&pattern) {
                        resp.content = re.replace_all(&resp.content, "_____").into_owned();
                    }
                }
            }
            let recheck = validate_socratic_response(
                &resp.content,
                socratic_mode,
                req.attempt,
                req.expected_answer.as_deref(),
            );
            resp.socratic_valid = recheck.valid;
            resp.socratic_violations = recheck.violations;
        } else {
            resp.socratic_valid = true;
            resp.socratic_violations.clear();
        }

        // 4. Extract harvestable PT-BR -> EN L1 errors from the learner's utterance + any structured model recast.
        let mut harvestable = detect_harvestable_errors(&req.user_message);
        for extra in extract_recast_blocks(&resp.content) {
            if !harvestable.iter().any(|h| {
                h.target_lemma.eq_ignore_ascii_case(&extra.target_lemma)
                    && h.wrong_text.eq_ignore_ascii_case(&extra.wrong_text)
            }) {
                harvestable.push(extra);
            }
        }
        resp.harvestable_errors = harvestable;

        resp
    }

    /// Generates a personalized ~120-word `i+1` English story weaving 5–8 due/weak FSRS lemmas.
    /// Supports `agy`, `codex`, `api`, and rich deterministic `mock` (with automatic fallback to `mock`).
    pub async fn generate_i_plus_1_story(&self, req: &GenerateStoryRequest) -> GeneratedStory {
        let requested_provider = req
            .provider_override
            .as_deref()
            .map(AiProviderKind::parse)
            .unwrap_or(self.config.default_provider);

        let prompt = build_i_plus_1_story_prompt(req);
        let raw_attempt: Result<(String, String), String> = match requested_provider {
            AiProviderKind::Mock => Err("use_mock".to_string()),
            AiProviderKind::Agy => match self.generate_story_via_agy(&prompt).await {
                Ok(res) => Ok(res),
                Err(err) => {
                    tracing::warn!("agy story generation failed ({err}); trying codex cloud failover");
                    self.generate_story_via_codex(&prompt).await
                }
            },
            AiProviderKind::Codex => match self.generate_story_via_codex(&prompt).await {
                Ok(res) => Ok(res),
                Err(err) => {
                    tracing::warn!("codex story generation failed ({err}); trying agy cloud failover");
                    self.generate_story_via_agy(&prompt).await
                }
            },
            AiProviderKind::Api => {
                let dummy = AiTurnRequest {
                    thread_id: "story-gen".to_string(),
                    profile_id: "story-gen".to_string(),
                    user_message: prompt.clone(),
                    mode: "coach".to_string(),
                    provider_override: Some("api".to_string()),
                    model_override: None,
                    codex_agent: false,
                    attempt: 1,
                    expected_answer: None,
                    learner_context: format!("cefr={}, domain={}", req.cefr_level, req.domain),
                    history: Vec::new(),
                };
                self.run_api(&dummy)
                    .await
                    .map(|r| (r.provider, r.content))
            }
        };

        if let Ok((provider, raw_text)) = raw_attempt {
            if let Some(story) = parse_generated_story_json(&raw_text, req, &provider) {
                return story;
            }
        }

        build_mock_i_plus_1_story(req)
    }

    async fn generate_story_via_agy(&self, prompt: &str) -> Result<(String, String), String> {
        let Some(agy_bin) = self.config.agy_bin.as_ref().filter(|p| p.is_file()) else {
            return Err("agy not available".to_string());
        };
        let out = invoke_agy_once(
            agy_bin,
            &self.config.workspace_dir,
            &self.config.agy_model,
            &self.config.agy_effort,
            self.config.timeout_seconds,
            None,
            prompt,
        )
        .await?;
        if !out.status.success() {
            return Err("agy story generation failed".to_string());
        }
        let parsed = parse_agy_json(&String::from_utf8_lossy(&out.stdout))?;
        let text = parsed
            .get("response")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "empty agy story response".to_string())?
            .to_string();
        Ok(("agy".to_string(), text))
    }

    async fn generate_story_via_codex(&self, prompt: &str) -> Result<(String, String), String> {
        let Some(codex_bin) = self.config.codex_bin.as_ref().filter(|p| p.is_file()) else {
            return Err("codex not available".to_string());
        };
        let args = build_codex_args(
            false,
            &self.config.wordbridge_bin,
            self.config.db_path.as_deref(),
            &self.config.codex_model,
            &self.config.codex_effort,
        );
        let mut cmd = Command::new(codex_bin);
        cmd.args(&args)
            .current_dir(&self.config.workspace_dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        apply_scrubbed_env(&mut cmd, true);
        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let mut child = cmd
            .spawn()
            .map_err(|e| format!("codex spawn error: {e}"))?;
        let res = if let (Some(mut stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take())
        {
            let mut reader = BufReader::new(stdout);
            tokio::time::timeout(
                Duration::from_secs(self.config.timeout_seconds),
                codex_jsonrpc_exchange(
                    &mut stdin,
                    &mut reader,
                    prompt,
                    &self.config.codex_model,
                    &self.config.codex_effort,
                    false,
                ),
            )
            .await
            .map_err(|_| "codex story timeout".to_string())
            .and_then(|r| r.map(|(_, ans)| ("codex".to_string(), ans)))
        } else {
            Err("codex stdio unavailable".to_string())
        };
        let _ = child.kill().await;
        res
    }

    // -------------------------------------------------------------------------
    // Provider 1: Antigravity CLI (`agy.EXE`)
    // -------------------------------------------------------------------------
    async fn run_agy(&self, req: &AiTurnRequest) -> Result<AiTurnResponse, String> {
        let Some(agy_bin) = self.config.agy_bin.as_ref().filter(|p| p.is_file()) else {
            return Err("agy.EXE not found".to_string());
        };

        let lock = self.sessions.lock_for(&req.thread_id);
        let _guard = lock.lock().await;

        let existing_conv = self.sessions.get(&req.thread_id);
        let model = req
            .model_override
            .clone()
            .filter(|m| is_safe_model_name(m))
            .unwrap_or_else(|| self.config.agy_model.clone());
        let effort = self.config.agy_effort.clone();

        let prompt_fresh = format!(
            "{WORDBRIDGE_SYSTEM_PREAMBLE}\n\nLearner Context:\n{}\n\nMode: {}\n\nLearner message:\n{}",
            req.learner_context, req.mode, req.user_message
        );
        let prompt_to_send = if existing_conv.is_some() {
            format!(
                "[Mode: {}]\n{}\n\nLearner message:\n{}",
                req.mode, req.learner_context, req.user_message
            )
        } else {
            prompt_fresh.clone()
        };

        let mut output = invoke_agy_once(
            agy_bin,
            &self.config.workspace_dir,
            &model,
            &effort,
            self.config.timeout_seconds,
            existing_conv.as_deref(),
            &prompt_to_send,
        )
        .await?;

        if !output.status.success() && existing_conv.is_some() {
            // Conversation may have expired; retry once fresh.
            output = invoke_agy_once(
                agy_bin,
                &self.config.workspace_dir,
                &model,
                &effort,
                self.config.timeout_seconds,
                None,
                &prompt_fresh,
            )
            .await?;
        }

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!(
                "agy CLI exited with {}: {}",
                output.status,
                redact_secrets(stderr.trim())
            ));
        }

        let stdout = String::from_utf8_lossy(&output.stdout);
        let parsed = parse_agy_json(&stdout)?;
        if let Some(conv_id) = parsed
            .get("conversation_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            self.sessions.set(&req.thread_id, conv_id);
        }

        let response_text = parsed
            .get("response")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "agy CLI returned empty response".to_string())?
            .to_string();

        Ok(AiTurnResponse {
            content: response_text,
            visual_blocks: Vec::new(),
            tool_calls: Vec::new(),
            proposals: Vec::new(),
            harvestable_errors: Vec::new(),
            provider: "agy".to_string(),
            model,
            latency_ms: 0,
            socratic_valid: true,
            socratic_violations: Vec::new(),
        })
    }

    // -------------------------------------------------------------------------
    // Provider 2: Codex App Server (`codex.exe`, ChatGPT auth)
    // -------------------------------------------------------------------------
    async fn run_codex(&self, req: &AiTurnRequest) -> Result<AiTurnResponse, String> {
        let Some(codex_bin) = self.config.codex_bin.as_ref().filter(|p| p.is_file()) else {
            return Err("codex.exe not found".to_string());
        };

        let lock = self.sessions.lock_for(&req.thread_id);
        let _guard = lock.lock().await;

        let agent = req.codex_agent;
        let codex_model = req
            .model_override
            .clone()
            .filter(|m| is_safe_model_name(m))
            .unwrap_or_else(|| self.config.codex_model.clone());
        let args = build_codex_args(
            agent,
            &self.config.wordbridge_bin,
            self.config.db_path.as_deref(),
            &codex_model,
            &self.config.codex_effort,
        );

        let mut cmd = Command::new(codex_bin);
        cmd.args(&args)
            .current_dir(&self.config.workspace_dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        apply_scrubbed_env(&mut cmd, true);

        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("failed to spawn codex.exe: {e}"))?;
        let mut stdin = child
            .stdin
            .take()
            .ok_or_else(|| "codex stdin unavailable".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "codex stdout unavailable".to_string())?;
        let mut reader = BufReader::new(stdout);

        let prompt_payload = json!({
            "learner_context": req.learner_context,
            "mode": req.mode,
            "history": req.history,
            "message": req.user_message,
        })
        .to_string();

        let timeout = Duration::from_secs(self.config.timeout_seconds);
        let exchange_res = tokio::time::timeout(
            timeout,
            codex_jsonrpc_exchange(
                &mut stdin,
                &mut reader,
                &prompt_payload,
                &codex_model,
                &self.config.codex_effort,
                agent,
            ),
        )
        .await;

        let _ = child.kill().await;

        let (model, answer) = exchange_res
            .map_err(|_| "codex_timeout".to_string())??;

        Ok(AiTurnResponse {
            content: answer,
            visual_blocks: Vec::new(),
            tool_calls: Vec::new(),
            proposals: Vec::new(),
            harvestable_errors: Vec::new(),
            provider: if agent { "codex_agent" } else { "codex_chat" }.to_string(),
            model,
            latency_ms: 0,
            socratic_valid: true,
            socratic_violations: Vec::new(),
        })
    }

    // -------------------------------------------------------------------------
    // Provider 3: Opt-in Direct HTTPS API (env keys only, never stored)
    // -------------------------------------------------------------------------
    async fn run_api(&self, req: &AiTurnRequest) -> Result<AiTurnResponse, String> {
        let Some((kind, default_model, api_key)) = detect_api_provider() else {
            return Err(
                "No direct API key configured (set GEMINI_API_KEY, OPENAI_API_KEY, or OPENCODE_API_KEY)"
                    .to_string(),
            );
        };
        let model = req
            .model_override
            .clone()
            .filter(|m| is_safe_model_name(m))
            .unwrap_or(default_model);

        let user_prompt = format!(
            "Learner Context:\n{}\n\nMode: {}\n\nUser:\n{}",
            req.learner_context, req.mode, req.user_message
        );

        let text = match kind {
            "gemini" => {
                let url = format!(
                    "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
                );
                let body = json!({
                    "systemInstruction": { "parts": [{ "text": WORDBRIDGE_SYSTEM_PREAMBLE }] },
                    "contents": [{ "role": "user", "parts": [{ "text": user_prompt }] }]
                });
                let resp = self
                    .http_client
                    .post(url)
                    .header("x-goog-api-key", api_key)
                    .json(&body)
                    .send()
                    .await
                    .map_err(|e| format!("Gemini API error: {e}"))?;
                if !resp.status().is_success() {
                    return Err(format!("Gemini API returned status {}", resp.status()));
                }
                let val: Value = resp
                    .json()
                    .await
                    .map_err(|e| format!("Gemini JSON decode failed: {e}"))?;
                val.pointer("/candidates/0/content/parts/0/text")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Gemini API returned empty content".to_string())?
                    .to_string()
            }
            _ => {
                let base_url = if kind == "opencode" {
                    std::env::var("OPENCODE_BASE_URL")
                        .unwrap_or_else(|_| "https://api.openai.com/v1".to_string())
                } else {
                    std::env::var("OPENAI_BASE_URL")
                        .unwrap_or_else(|_| "https://api.openai.com/v1".to_string())
                };
                let url = format!("{}/chat/completions", base_url.trim_end_matches('/'));
                let body = json!({
                    "model": model,
                    "messages": [
                        { "role": "system", "content": WORDBRIDGE_SYSTEM_PREAMBLE },
                        { "role": "user", "content": user_prompt }
                    ]
                });
                let resp = self
                    .http_client
                    .post(url)
                    .bearer_auth(api_key)
                    .json(&body)
                    .send()
                    .await
                    .map_err(|e| format!("OpenAI-compatible API error: {e}"))?;
                if !resp.status().is_success() {
                    return Err(format!("API returned status {}", resp.status()));
                }
                let val: Value = resp
                    .json()
                    .await
                    .map_err(|e| format!("API JSON decode failed: {e}"))?;
                val.pointer("/choices/0/message/content")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "API returned empty content".to_string())?
                    .to_string()
            }
        };

        Ok(AiTurnResponse {
            content: text,
            visual_blocks: Vec::new(),
            tool_calls: Vec::new(),
            proposals: Vec::new(),
            harvestable_errors: Vec::new(),
            provider: format!("api_{kind}"),
            model,
            latency_ms: 0,
            socratic_valid: true,
            socratic_violations: Vec::new(),
        })
    }

    // -------------------------------------------------------------------------
    // Provider 4: Deterministic Offline Mock (rich Socratic + wb-visual + proposals)
    // -------------------------------------------------------------------------
    fn run_mock(&self, req: &AiTurnRequest) -> AiTurnResponse {
        let lower = req.user_message.to_ascii_lowercase();
        let mode_lower = req.mode.to_ascii_lowercase();

        if mode_lower == "guided_practice" && req.attempt <= 1 {
            let hint = "### Pista Socrática (Tentativa 1)\n\n\
                Observe o contexto da frase e pense na **função gramatical** do espaço em branco.\n\
                > [!TIP] Tente lembrar a palavra em inglês ligada à ideia principal da sentença antes de ver a resposta.";
            return AiTurnResponse {
                content: hint.to_string(),
                visual_blocks: Vec::new(),
                tool_calls: Vec::new(),
                proposals: Vec::new(),
                harvestable_errors: Vec::new(),
                provider: "mock".to_string(),
                model: "wordbridge-socratic-mock-v2".to_string(),
                latency_ms: 1,
                socratic_valid: true,
                socratic_violations: Vec::new(),
            };
        }

        if mode_lower == "conversation" || mode_lower == "mission_roleplay" {
            let content = "Great opening! Your message is clear and polite for a daily standup.\n\n\
                > [!TIP] Try linking yesterday's result to today's priority with *\"so today I'm focusing on...\"*.\n\n\
                What is your main blocker right now?";
            return AiTurnResponse {
                content: content.to_string(),
                visual_blocks: Vec::new(),
                tool_calls: vec![json!({
                    "name": "list_missions",
                    "arguments": {},
                    "ok": true
                })],
                proposals: Vec::new(),
                harvestable_errors: Vec::new(),
                provider: "mock".to_string(),
                model: "wordbridge-socratic-mock-v2".to_string(),
                latency_ms: 1,
                socratic_valid: true,
                socratic_violations: Vec::new(),
            };
        }

        let mut proposals = Vec::new();
        let mut tool_calls = vec![json!({
            "name": "get_weak_words",
            "arguments": { "limit": 5 },
            "ok": true
        })];

        let visual_block = if lower.contains("session") || lower.contains("sessão") || lower.contains("drill") {
            proposals.push(ProposedAction {
                proposal_type: "custom_session".to_string(),
                title: "10-Minute Focused Weak-Word Drill".to_string(),
                summary: "Curated FSRS-6 micro-session targeting your highest-lapse work & everyday words."
                    .to_string(),
                payload: json!({
                    "focus": "weak_work_words",
                    "card_ids": [],
                    "card_count": 10
                }),
            });
            tool_calls.push(json!({
                "name": "build_custom_session",
                "arguments": { "focus": "weak_work_words", "card_count": 10 },
                "ok": true
            }));
            json!({
                "version": 1,
                "kind": "steps",
                "title": "10-Minute Standup Drill",
                "subtitle": "Structured FSRS-6 micro-session",
                "steps": [
                    { "step": 1, "label": "Warmup", "detail": "Review 3 due high-frequency words", "status": "active" },
                    { "step": 2, "label": "Cloze Recall", "detail": "Complete 5 work-context sentences", "status": "pending" },
                    { "step": 3, "label": "Speak Aloud", "detail": "Record a 20s status update", "status": "pending" }
                ]
            })
        } else if lower.contains("mission") || lower.contains("missão") {
            proposals.push(ProposedAction {
                proposal_type: "create_mission".to_string(),
                title: "Standup Blocker Phrases".to_string(),
                summary: "Add a 4-step micro-mission for reporting blockers clearly in English."
                    .to_string(),
                payload: json!({
                    "title": "Standup Blocker Phrases",
                    "description": "Report yesterday's progress, today's plan, and blockers concisely.",
                    "cefr_level": "A2",
                    "domain": "work_standup",
                    "target_lemmas": ["update", "blocker", "review", "priority"]
                }),
            });
            json!({
                "version": 1,
                "kind": "comparison",
                "title": "Standup Phrasing Upgrade",
                "columns": ["Direct", "Natural Workplace English"],
                "rows": [
                    ["I have a problem", "I hit a small blocker on the API patch."],
                    ["I will finish today", "I'm on track to wrap this up by end of day."]
                ]
            })
        } else {
            json!({
                "version": 1,
                "kind": "metrics",
                "title": "Coach Snapshot",
                "subtitle": "Local FSRS-6 readiness",
                "items": [
                    { "label": "Target Retention", "value": "90%", "tone": "positive" },
                    { "label": "Recommended Focus", "value": "Cloze + Recall", "tone": "neutral" }
                ]
            })
        };

        let content = format!(
            "## Plano de Estudo Sugerido\n\n\
            Analisei seu estado atual no WordBridge Coach para o pedido: **{}**.\n\n\
            - Priorize **recuperação ativa (cloze)** antes de reler a tradução.\n\
            - Mantenha frases curtas e naturais em voz alta.\n\n\
            > [!NOTE] Qualquer alteração no seu plano só será aplicada após sua aprovação explícita.",
            req.user_message.trim()
        );

        AiTurnResponse {
            content,
            visual_blocks: vec![visual_block],
            tool_calls,
            proposals,
            harvestable_errors: Vec::new(),
            provider: "mock".to_string(),
            model: "wordbridge-socratic-mock-v2".to_string(),
            latency_ms: 1,
            socratic_valid: true,
            socratic_violations: Vec::new(),
        }
    }
}

// =============================================================================
// Subprocess & Parsing Helpers
// =============================================================================

async fn invoke_agy_once(
    agy_bin: &Path,
    workspace: &Path,
    model: &str,
    effort: &str,
    timeout_seconds: u64,
    conv_id: Option<&str>,
    prompt: &str,
) -> Result<std::process::Output, String> {
    let mut cmd = Command::new(agy_bin);
    cmd.arg("--model")
        .arg(model)
        .arg("--effort")
        .arg(effort)
        .arg("--mode")
        .arg("auto")
        .arg("--output-format")
        .arg("json")
        .arg("--print-timeout")
        .arg(format!("{timeout_seconds}s"));
    if let Some(cid) = conv_id {
        cmd.arg("--conversation").arg(cid);
    }
    cmd.arg("-p")
        .arg(prompt)
        .current_dir(workspace)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    apply_scrubbed_env(&mut cmd, false);

    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    tokio::time::timeout(Duration::from_secs(timeout_seconds + 15), cmd.output())
        .await
        .map_err(|_| "agy_cli_timeout".to_string())?
        .map_err(|e| format!("failed to run agy CLI: {e}"))
}

/// Parses JSON stdout from `agy.EXE` (direct JSON or last JSON object line).
pub fn parse_agy_json(raw_stdout: &str) -> Result<Value, String> {
    let trimmed = raw_stdout.trim();
    if trimmed.is_empty() {
        return Err("agy CLI returned empty stdout".to_string());
    }
    if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
        if val.is_object() {
            return Ok(val);
        }
    }
    for line in trimmed.lines().rev() {
        let candidate = line.trim();
        if candidate.starts_with('{') && candidate.ends_with('}') {
            if let Ok(val) = serde_json::from_str::<Value>(candidate) {
                if val.is_object() {
                    return Ok(val);
                }
            }
        }
    }
    Err("invalid JSON output from agy CLI".to_string())
}

/// Builds `codex.exe app-server -c ...` args following `adro_codex.py` security policy:
/// - `features.shell_tool=false` in BOTH chat and agent modes
/// - Disables all existing MCP servers from `~/.codex/config.toml`
/// - In `agent=true` mode, mounts ONLY the `wordbridge` stdio MCP server with explicit
///   12-tool `enabled_tools` allowlist.
pub fn build_codex_args(
    agent: bool,
    wordbridge_bin: &Path,
    db_path: Option<&Path>,
    codex_model: &str,
    codex_effort: &str,
) -> Vec<String> {
    let mut options = vec![
        "model_provider=openai".to_string(),
        format!(
            "model={}",
            serde_json::to_string(codex_model).unwrap_or_else(|_| "\"gpt-6-luna\"".to_string())
        ),
        format!(
            "model_reasoning_effort={}",
            serde_json::to_string(codex_effort).unwrap_or_else(|_| "\"low\"".to_string())
        ),
        "web_search=disabled".to_string(),
        "features.plugins=false".to_string(),
        "features.apps=false".to_string(),
        "features.hooks=false".to_string(),
        "features.shell_tool=false".to_string(),
        "sandbox_workspace_write.network_access=false".to_string(),
        r#"shell_environment_policy.exclude=["*TOKEN*","*SECRET*","*PASSWORD*","*API_KEY*"]"#
            .to_string(),
        "features.multi_agent=false".to_string(),
        "features.memories=false".to_string(),
    ];

    for server_name in read_codex_config_mcp_servers() {
        options.push(format!("mcp_servers.{server_name}.enabled=false"));
    }

    if agent {
        let mut mcp_args = vec!["mcp".to_string()];
        if let Some(db) = db_path {
            mcp_args.push("--db".to_string());
            mcp_args.push(db.to_string_lossy().into_owned());
        }
        options.push(format!(
            "mcp_servers.wordbridge.command={}",
            serde_json::to_string(&wordbridge_bin.to_string_lossy().as_ref()).unwrap_or_default()
        ));
        options.push(format!(
            "mcp_servers.wordbridge.args={}",
            serde_json::to_string(&mcp_args).unwrap_or_default()
        ));
        options.push(format!(
            "mcp_servers.wordbridge.enabled_tools={}",
            serde_json::to_string(WORDBRIDGE_MCP_TOOLS).unwrap_or_default()
        ));
    }

    let mut args = vec!["app-server".to_string()];
    for opt in options {
        args.push("-c".to_string());
        args.push(opt);
    }
    args
}

async fn codex_jsonrpc_exchange(
    stdin: &mut tokio::process::ChildStdin,
    reader: &mut BufReader<tokio::process::ChildStdout>,
    prompt: &str,
    codex_model: &str,
    effort: &str,
    agent: bool,
) -> Result<(String, String), String> {
    async fn send_msg(
        stdin: &mut tokio::process::ChildStdin,
        msg: Value,
    ) -> Result<(), String> {
        let line = format!("{}\n", msg);
        stdin
            .write_all(line.as_bytes())
            .await
            .map_err(|e| format!("codex write error: {e}"))?;
        stdin
            .flush()
            .await
            .map_err(|e| format!("codex flush error: {e}"))
    }

    async fn read_msg(
        reader: &mut BufReader<tokio::process::ChildStdout>,
    ) -> Result<Value, String> {
        let mut line = String::new();
        let n = reader
            .read_line(&mut line)
            .await
            .map_err(|e| format!("codex read error: {e}"))?;
        if n == 0 || line.len() > 4_000_000 {
            return Err("invalid_codex_frame".to_string());
        }
        serde_json::from_str::<Value>(&line).map_err(|e| format!("codex json error: {e}"))
    }

    async fn call_rpc(
        stdin: &mut tokio::process::ChildStdin,
        reader: &mut BufReader<tokio::process::ChildStdout>,
        id: u64,
        method: &str,
        params: Value,
        answer: &mut String,
        completed: &mut bool,
    ) -> Result<Value, String> {
        send_msg(
            stdin,
            json!({ "id": id, "method": method, "params": params }),
        )
        .await?;
        loop {
            let msg = read_msg(reader).await?;
            handle_codex_notification(&msg, answer, completed)?;
            if msg.get("id").and_then(|v| v.as_u64()) == Some(id) {
                if msg.get("error").is_some() {
                    return Err("codex_rpc_error".to_string());
                }
                return Ok(msg.get("result").cloned().unwrap_or(Value::Null));
            }
        }
    }

    let mut answer = String::new();
    let mut completed = false;

    call_rpc(
        stdin,
        reader,
        1,
        "initialize",
        json!({ "clientInfo": { "name": "wordbridge-coach", "version": env!("CARGO_PKG_VERSION") } }),
        &mut answer,
        &mut completed,
    )
    .await?;
    send_msg(stdin, json!({ "method": "initialized", "params": {} })).await?;

    let account = call_rpc(
        stdin,
        reader,
        2,
        "account/read",
        json!({}),
        &mut answer,
        &mut completed,
    )
    .await?;
    if account.pointer("/account/type").and_then(|v| v.as_str()) != Some("chatgpt") {
        return Err("chatgpt_login_required".to_string());
    }

    let instructions = if agent {
        WORDBRIDGE_SYSTEM_PREAMBLE
    } else {
        "You are WordBridge Coach v2. Respond concisely in pt-BR with English examples. Chat only; do not invoke tools."
    };

    let thread = call_rpc(
        stdin,
        reader,
        3,
        "thread/start",
        json!({
            "ephemeral": true,
            "model": codex_model,
            "modelProvider": "openai",
            "sandbox": "read-only",
            "approvalPolicy": "never",
            "developerInstructions": instructions,
        }),
        &mut answer,
        &mut completed,
    )
    .await?;

    let thread_id = thread
        .pointer("/thread/id")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "missing_codex_thread_id".to_string())?
        .to_string();
    let model = thread
        .get("model")
        .and_then(|v| v.as_str())
        .unwrap_or(codex_model)
        .to_string();

    call_rpc(
        stdin,
        reader,
        4,
        "turn/start",
        json!({
            "threadId": thread_id,
            "effort": effort,
            "input": [{ "type": "text", "text": prompt }],
        }),
        &mut answer,
        &mut completed,
    )
    .await?;

    while !completed {
        let msg = read_msg(reader).await?;
        handle_codex_notification(&msg, &mut answer, &mut completed)?;
    }

    if answer.trim().is_empty() {
        return Err("empty_codex_answer".to_string());
    }
    Ok((model, answer))
}

fn handle_codex_notification(
    msg: &Value,
    answer: &mut String,
    completed: &mut bool,
) -> Result<(), String> {
    let method = msg.get("method").and_then(|v| v.as_str()).unwrap_or("");
    let params = msg.get("params").unwrap_or(&Value::Null);
    if method == "item/completed" {
        if let Some(item) = params.get("item") {
            let item_type = item.get("type").and_then(|v| v.as_str()).unwrap_or("");
            let phase = item.get("phase").and_then(|v| v.as_str()).unwrap_or("");
            if item_type == "agentMessage" && phase != "commentary" {
                if let Some(text) = item.get("text").and_then(|v| v.as_str()) {
                    *answer = text.to_string();
                }
            }
        }
    } else if method == "turn/completed" {
        if params.pointer("/turn/status").and_then(|v| v.as_str()) != Some("completed") {
            return Err("codex_turn_failed".to_string());
        }
        *completed = true;
    }
    Ok(())
}

/// Scrubs sensitive environment variables (`*TOKEN*`, `*SECRET*`, `*API_KEY*`, `*PASSWORD*`)
/// before spawning `agy.EXE` or `codex.exe`.
pub fn apply_scrubbed_env(cmd: &mut Command, codex_mode: bool) {
    cmd.env_clear();
    for (k, v) in std::env::vars() {
        let upper = k.to_ascii_uppercase();
        if upper.contains("TOKEN")
            || upper.contains("SECRET")
            || upper.contains("API_KEY")
            || upper.contains("PASSWORD")
        {
            continue;
        }
        if codex_mode
            && (upper.starts_with("OPENAI_")
                || upper.starts_with("AGY_")
                || upper.starts_with("SECRETARY_")
                || upper == "CODEX_API_KEY")
        {
            continue;
        }
        cmd.env(k, v);
    }
    cmd.env("PYTHONUTF8", "1");
}

/// Extracts and validates all fenced ```wb-visual JSON blocks from markdown content.
pub fn extract_and_validate_visual_blocks(markdown: &str) -> Vec<Value> {
    let mut blocks = Vec::new();
    let Ok(re) = Regex::new(r"(?s)```wb-visual\s*\r?\n(.*?)\r?\n```") else {
        return blocks;
    };
    for cap in re.captures_iter(markdown) {
        if let Some(m) = cap.get(1) {
            let raw = m.as_str().trim();
            if let Ok(valid) = validate_visual_block_json(raw) {
                if let Ok(val) = serde_json::to_value(valid) {
                    blocks.push(val);
                }
            }
        }
    }
    blocks
}

fn parse_socratic_mode(mode: &str) -> SocraticMode {
    match mode.trim().to_ascii_lowercase().as_str() {
        "guided_practice" | "practice" => SocraticMode::GuidedPractice,
        "conversation" | "mission_roleplay" | "roleplay" => SocraticMode::Conversation,
        _ => SocraticMode::Explanation,
    }
}

fn is_safe_model_name(model: &str) -> bool {
    let trimmed = model.trim();
    (2..=80).contains(&trimmed.len())
        && trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | ':'))
}

fn detect_agy_bin() -> Option<PathBuf> {
    if let Ok(custom) = std::env::var("WORDBRIDGE_AGY_BIN") {
        let p = PathBuf::from(custom);
        if p.is_file() {
            return Some(p);
        }
    }
    if let Some(found) = find_on_path(&["agy.EXE", "agy.exe", "agy"]) {
        return Some(found);
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let winget = PathBuf::from(local)
            .join("Microsoft")
            .join("WinGet")
            .join("Links")
            .join("agy.EXE");
        if winget.is_file() {
            return Some(winget);
        }
    }
    None
}

fn detect_codex_bin() -> Option<PathBuf> {
    if let Ok(appdata) = std::env::var("APPDATA") {
        let base = PathBuf::from(appdata)
            .join("npm")
            .join("node_modules")
            .join("@openai")
            .join("codex")
            .join("node_modules");
        if let Ok(entries) = std::fs::read_dir(&base) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if name.starts_with("@openai") {
                    continue;
                }
                let vendor = entry.path().join("vendor");
                if let Ok(v_entries) = std::fs::read_dir(vendor) {
                    for ve in v_entries.flatten() {
                        let candidate = ve.path().join("bin").join("codex.exe");
                        if candidate.is_file() {
                            return Some(candidate);
                        }
                    }
                }
            }
        }
        // Also check nested `@openai/codex-win32-*` layout.
        let scoped = base.join("@openai");
        if let Ok(entries) = std::fs::read_dir(&scoped) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if name.starts_with("codex-win32-") {
                    let vendor = entry.path().join("vendor");
                    if let Ok(v_entries) = std::fs::read_dir(vendor) {
                        for ve in v_entries.flatten() {
                            let candidate = ve.path().join("bin").join("codex.exe");
                            if candidate.is_file() {
                                return Some(candidate);
                            }
                        }
                    }
                }
            }
        }
    }
    find_on_path(&["codex.exe", "codex"])
}

fn find_on_path(names: &[&str]) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        for name in names {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn read_codex_config_mcp_servers() -> Vec<String> {
    let home = std::env::var("CODEX_HOME")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var("USERPROFILE")
                .or_else(|_| std::env::var("HOME"))
                .ok()
                .map(|h| PathBuf::from(h).join(".codex"))
        });
    let Some(config_path) = home.map(|h| h.join("config.toml")) else {
        return Vec::new();
    };
    let Ok(raw) = std::fs::read_to_string(config_path) else {
        return Vec::new();
    };
    let mut names = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("[mcp_servers.") {
            if let Some(name) = rest.strip_suffix(']') {
                let clean = name.split('.').next().unwrap_or("").trim();
                if !clean.is_empty()
                    && clean
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
                    && !names.iter().any(|n| n == clean)
                {
                    names.push(clean.to_string());
                }
            }
        }
    }
    names
}

/// Returns `(provider_tag, default_model, api_key)` if an opt-in direct API key is present.
fn detect_api_provider() -> Option<(&'static str, String, String)> {
    if let Ok(key) = std::env::var("GEMINI_API_KEY") {
        if !key.trim().is_empty() {
            let model = std::env::var("WORDBRIDGE_GEMINI_API_MODEL")
                .ok()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| "gemini-helium-low".to_string());
            return Some(("gemini", model, key));
        }
    }
    if let Ok(key) = std::env::var("OPENAI_API_KEY") {
        if !key.trim().is_empty() {
            let model = std::env::var("WORDBRIDGE_OPENAI_API_MODEL")
                .ok()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| "gpt-6-luna".to_string());
            return Some(("openai", model, key));
        }
    }
    if let Ok(key) = std::env::var("OPENCODE_API_KEY") {
        if !key.trim().is_empty() {
            let model = std::env::var("WORDBRIDGE_OPENAI_API_MODEL")
                .ok()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| "gpt-6-luna".to_string());
            return Some(("opencode", model, key));
        }
    }
    None
}

// =============================================================================
// v2.1 Pedagogy Helpers: Harvestable L1 Errors & i+1 Story Generation
// =============================================================================

/// Maps `wb_core::contrastive::detect_l1_traps_in_utterance` hits into flat frontend DTOs.
pub fn detect_harvestable_errors(user_message: &str) -> Vec<HarvestableErrorDto> {
    wb_core::contrastive::detect_l1_traps_in_utterance(user_message)
        .into_iter()
        .map(|err| {
            let category = serde_json::to_value(err.hit.category)
                .ok()
                .and_then(|v| v.as_str().map(String::from))
                .unwrap_or_else(|| "l1_contrastive".to_string());
            let target_lemma = infer_target_lemma_from_hit(&err.hit.id, &err.hit.natural_en);
            HarvestableErrorDto {
                wrong_text: err.matched_fragment,
                natural_text: err.hit.natural_en,
                target_lemma,
                explanation_pt: err.hit.explanation_pt,
                l1_category: category,
            }
        })
        .collect()
}

fn infer_target_lemma_from_hit(hit_id: &str, natural_en: &str) -> String {
    // e.g. "l1-fc-actually-currently" -> "currently", "l1-prep-depend-on" -> "depend on"
    let parts: Vec<&str> = hit_id.split('-').collect();
    if parts.len() >= 4 {
        match parts[1] {
            "fc" => return parts[3..].join(" "),
            "prep" | "col" => return parts[2..].join(" "),
            _ => {}
        }
    }
    natural_en
        .split_whitespace()
        .find(|w| w.len() >= 3 && w.chars().all(|c| c.is_ascii_alphabetic()))
        .map(|w| w.to_ascii_lowercase())
        .unwrap_or_else(|| "usage".to_string())
}

/// Extracts optional fenced ```wb-recast JSON blocks returned by an AI provider.
pub fn extract_recast_blocks(content: &str) -> Vec<HarvestableErrorDto> {
    let Ok(re) = Regex::new(r"(?s)```wb-recast\s*\r?\n(.*?)\r?\n```") else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for cap in re.captures_iter(content) {
        let Some(raw) = cap.get(1).map(|m| m.as_str().trim()) else {
            continue;
        };
        if let Ok(items) = serde_json::from_str::<Vec<HarvestableErrorDto>>(raw) {
            for item in items {
                if !item.natural_text.trim().is_empty() && !item.target_lemma.trim().is_empty() {
                    out.push(item);
                }
            }
        } else if let Ok(single) = serde_json::from_str::<HarvestableErrorDto>(raw) {
            if !single.natural_text.trim().is_empty() && !single.target_lemma.trim().is_empty() {
                out.push(single);
            }
        }
    }
    out
}

fn build_i_plus_1_story_prompt(req: &GenerateStoryRequest) -> String {
    let lemma_list: Vec<String> = req
        .target_lemmas
        .iter()
        .map(|t| format!("{} ({})", t.lemma, t.pt_br_gloss))
        .collect();
    let topic_hint = req
        .topic
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("everyday progress and teamwork");
    format!(
        "Write a natural ~120-word English reading passage at CEFR {} in domain '{}' about '{}'. \
        Weave ALL of these target FSRS vocabulary words naturally into the story: {}. \
        Keep ~92-95% of the remaining vocabulary familiar (i+1 comprehensible input) and include natural collocations. \
        Return ONLY valid JSON with keys: \
        {{\"title\":\"...\",\"body\":\"...\",\"glossary\":{{\"word\":\"pt-BR gloss\"}},\"rationale_pt\":\"...\"}}.",
        req.cefr_level,
        req.domain,
        topic_hint,
        lemma_list.join(", ")
    )
}

fn parse_generated_story_json(
    raw: &str,
    req: &GenerateStoryRequest,
    provider: &str,
) -> Option<GeneratedStory> {
    let trimmed = raw.trim();
    let json_slice = if let (Some(start), Some(end)) = (trimmed.find('{'), trimmed.rfind('}')) {
        &trimmed[start..=end]
    } else {
        trimmed
    };
    let val: Value = serde_json::from_str(json_slice).ok()?;
    let title = val.get("title")?.as_str()?.trim().to_string();
    let body = val.get("body")?.as_str()?.trim().to_string();
    if title.is_empty() || body.split_whitespace().count() < 30 {
        return None;
    }

    let mut glossary = HashMap::new();
    for t in &req.target_lemmas {
        if !t.pt_br_gloss.trim().is_empty() {
            glossary.insert(t.lemma.to_ascii_lowercase(), t.pt_br_gloss.clone());
        }
    }
    if let Some(obj) = val.get("glossary").and_then(|v| v.as_object()) {
        for (k, v) in obj {
            if let Some(gloss) = v.as_str() {
                glossary.insert(k.to_ascii_lowercase(), gloss.trim().to_string());
            }
        }
    }

    let body_lower = body.to_ascii_lowercase();
    let target_lemmas_used: Vec<String> = req
        .target_lemmas
        .iter()
        .filter(|t| body_lower.contains(&t.lemma.to_ascii_lowercase()))
        .map(|t| t.lemma.clone())
        .collect();

    let rationale_pt = val
        .get("rationale_pt")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or_else(|| {
            format!(
                "História i+1 ({}) tecida com {} palavras prioritárias da sua fila FSRS-6.",
                req.cefr_level,
                target_lemmas_used.len()
            )
        });

    Some(GeneratedStory {
        title,
        cefr_level: req.cefr_level.clone(),
        domain: req.domain.clone(),
        body,
        glossary,
        target_lemmas_used,
        rationale_pt,
        provider: provider.to_string(),
    })
}

/// Deterministic ~120-word `i+1` story builder weaving the learner's exact 5–8 FSRS target lemmas.
pub fn build_mock_i_plus_1_story(req: &GenerateStoryRequest) -> GeneratedStory {
    let default_targets = [
        ("schedule", "agenda / cronograma"),
        ("update", "atualização"),
        ("clarify", "esclarecer"),
        ("focus", "focar"),
        ("review", "revisar"),
        ("deadline", "prazo final"),
    ];

    let targets: Vec<StoryTargetLemma> = if req.target_lemmas.is_empty() {
        default_targets
            .iter()
            .map(|(l, g)| StoryTargetLemma {
                lemma: (*l).to_string(),
                pt_br_gloss: (*g).to_string(),
            })
            .collect()
    } else {
        req.target_lemmas.iter().take(8).cloned().collect()
    };

    let get_lemma = |idx: usize| -> String {
        targets
            .get(idx % targets.len())
            .map(|t| t.lemma.clone())
            .unwrap_or_else(|| "plan".to_string())
    };

    let l0 = get_lemma(0);
    let l1 = get_lemma(1);
    let l2 = get_lemma(2);
    let l3 = get_lemma(3);
    let l4 = get_lemma(4);
    let l5 = get_lemma(5);
    let extra_sentence = if targets.len() > 6 {
        let extras: Vec<String> = targets[6..].iter().map(|t| t.lemma.clone()).collect();
        format!(
            " Before wrapping up, they also took time to check {} and make sure every detail was clear.",
            extras.join(" and ")
        )
    } else {
        String::new()
    };

    let topic_label = req
        .topic
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("A Focused Morning Plan");

    let domain_scene = match req.domain.trim().to_ascii_lowercase().as_str() {
        "work" | "work_standup" | "meetings" => "at the office before the morning standup",
        "travel" => "at the airport terminal before boarding the flight",
        "tech" | "engineering" => "in the product team room before the sprint demo",
        _ => "at a quiet neighborhood cafe before starting the day",
    };

    let title = format!("i+1 Story: {topic_label} ({})", req.cefr_level);
    let body = format!(
        "Early on Tuesday morning, Clara and Lucas met {domain_scene} to prepare for a busy week. \
        First, Clara opened her notebook and talked about {l0}, because she wanted everyone to feel calm and ready. \
        Lucas listened carefully and shared a quick note about {l1} while they drank fresh coffee together. \
        After five minutes, they decided to look closely at {l2} so they would not miss any small details later. \
        During the conversation, Clara smiled and said that paying attention to {l3} always saves time when things move fast. \
        Before leaving, Lucas wrote down a short reminder about {l4} and asked Clara to double-check {l5} in the afternoon.{extra_sentence} \
        By the end of the day, they felt proud of their steady progress and ready for the next step."
    );

    let mut glossary = HashMap::new();
    let mut target_lemmas_used = Vec::new();
    for t in &targets {
        glossary.insert(t.lemma.to_ascii_lowercase(), t.pt_br_gloss.clone());
        if !target_lemmas_used.contains(&t.lemma) {
            target_lemmas_used.push(t.lemma.clone());
        }
    }

    let rationale_pt = format!(
        "História i+1 ({}) gerada com {} palavras prioritárias da sua fila FSRS-6 ({}) em contexto natural.",
        req.cefr_level,
        target_lemmas_used.len(),
        target_lemmas_used.join(", ")
    );

    GeneratedStory {
        title,
        cefr_level: req.cefr_level.clone(),
        domain: req.domain.clone(),
        body,
        glossary,
        target_lemmas_used,
        rationale_pt,
        provider: "mock".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cloud_model_defaults_use_gemini_helium_low_and_gpt_6_luna_low() {
        let cfg = AiGatewayConfig::auto_detect(&std::env::temp_dir(), None);
        if std::env::var("WORDBRIDGE_AGY_MODEL").is_err() {
            assert_eq!(cfg.agy_model, "gemini-helium-low");
        }
        if std::env::var("WORDBRIDGE_AGY_EFFORT").is_err() {
            assert_eq!(cfg.agy_effort, "low");
        }
        if std::env::var("WORDBRIDGE_CODEX_MODEL").is_err() {
            assert_eq!(cfg.codex_model, "gpt-6-luna");
        }
        if std::env::var("WORDBRIDGE_CODEX_EFFORT").is_err() {
            assert_eq!(cfg.codex_effort, "low");
        }
    }

    #[test]
    fn codex_args_pin_gpt_6_luna_low_and_disable_shell_tool() {
        let args = build_codex_args(
            true,
            &PathBuf::from("wordbridge.exe"),
            None,
            "gpt-6-luna",
            "low",
        );
        assert!(args.iter().any(|a| a == r#"model="gpt-6-luna""#));
        assert!(args.iter().any(|a| a == r#"model_reasoning_effort="low""#));
        assert!(args.iter().any(|a| a == "features.shell_tool=false"));
        assert!(args
            .iter()
            .any(|a| a.starts_with("mcp_servers.wordbridge.enabled_tools=")));
    }
}
