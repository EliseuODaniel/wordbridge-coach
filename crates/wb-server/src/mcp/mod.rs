//! Spec-compliant MCP JSON-RPC 2.0 server for WordBridge Coach v2.
//!
//! Shared between:
//! - `wordbridge mcp` (newline-delimited JSON-RPC 2.0 over stdin/stdout; logs strictly to stderr)
//! - `POST /mcp` (Streamable HTTP, loopback-only)
//!
//! Implements `initialize`, `notifications/initialized`, `ping`, `tools/list`, and `tools/call`
//! for all 12 allowlisted tools in `docs/V2_CONTRACTS.md §3.1`, enforcing `wb_core::policy`
//! and recording receipts in `mcp_audit_logs`.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Instant;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use wb_core::pedagogy::Strand;
use wb_core::policy::{evaluate_tool_policy, CapabilityClass, PolicyDecision};
use wb_core::reader::{analyze_reading_text, simple_lemma};
use wb_storage::assistant::{
    create_proposal, create_thread, get_mcp_audit_by_idempotency_key, list_threads,
    record_mcp_audit, CreateProposalInput, CreateThreadInput, RecordMcpAuditInput,
};
use wb_storage::profiles::{get_profile, resolve_profile_id};
use wb_storage::progress::{
    create_mission, get_progress_report, get_today_summary, list_missions, CreateMissionInput,
};
use wb_storage::readings::{
    create_reading, get_learner_lemma_statuses, mine_sentence_card, CreateReadingInput,
    MineSentenceInput,
};
use wb_storage::strands::{get_four_strands_balance, log_strand_activity};
use wb_storage::study::{
    create_custom_session, get_due_queue, get_study_next, get_weak_words, search_lexicon_fts,
    StudyMode, StudyNextRequest,
};
use wb_storage::Database;

use crate::ai_gateway::{
    build_mock_i_plus_1_story, AiGateway, GenerateStoryRequest, StoryTargetLemma,
};

pub const MCP_PROTOCOL_VERSION: &str = "2024-11-05";

/// Incoming JSON-RPC 2.0 request / notification.
#[derive(Debug, Clone, Deserialize)]
pub struct JsonRpcRequest {
    #[serde(default)]
    pub jsonrpc: Option<String>,
    #[serde(default)]
    pub id: Option<Value>,
    pub method: String,
    #[serde(default)]
    pub params: Option<Value>,
}

/// Outgoing JSON-RPC 2.0 response.
#[derive(Debug, Clone, Serialize)]
pub struct JsonRpcResponse {
    pub jsonrpc: &'static str,
    pub id: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<JsonRpcError>,
}

#[derive(Debug, Clone, Serialize)]
pub struct JsonRpcError {
    pub code: i64,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
}

impl JsonRpcResponse {
    pub fn ok(id: Value, result: Value) -> Self {
        Self {
            jsonrpc: "2.0",
            id,
            result: Some(result),
            error: None,
        }
    }

    pub fn err(id: Value, code: i64, message: impl Into<String>, data: Option<Value>) -> Self {
        Self {
            jsonrpc: "2.0",
            id,
            result: None,
            error: Some(JsonRpcError {
                code,
                message: message.into(),
                data,
            }),
        }
    }
}

/// Stateful MCP JSON-RPC 2.0 server backed by `wb_storage::Database`.
#[derive(Clone)]
pub struct McpServer {
    db: Database,
    ai: Option<Arc<AiGateway>>,
    assistant_origin: bool,
}

impl McpServer {
    pub fn new(db: Database, assistant_origin: bool) -> Self {
        Self {
            db,
            ai: None,
            assistant_origin,
        }
    }

    pub fn with_ai(db: Database, ai: Arc<AiGateway>, assistant_origin: bool) -> Self {
        Self {
            db,
            ai: Some(ai),
            assistant_origin,
        }
    }

    /// Runs the newline-delimited JSON-RPC 2.0 loop over stdin/stdout.
    pub async fn run_stdio(&self) -> std::io::Result<()> {
        let stdin = tokio::io::stdin();
        let mut stdout = tokio::io::stdout();
        let mut reader = BufReader::new(stdin);
        let mut line = String::new();

        loop {
            line.clear();
            let bytes = reader.read_line(&mut line).await?;
            if bytes == 0 {
                break;
            }
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            let response = match serde_json::from_str::<JsonRpcRequest>(trimmed) {
                Ok(req) => self.handle_request(req).await,
                Err(err) => Some(JsonRpcResponse::err(
                    Value::Null,
                    -32700,
                    format!("Parse error: {err}"),
                    None,
                )),
            };
            if let Some(resp) = response {
                let encoded = serde_json::to_string(&resp).unwrap_or_else(|_| {
                    r#"{"jsonrpc":"2.0","id":null,"error":{"code":-32603,"message":"Serialization failure"}}"#
                        .to_string()
                });
                stdout.write_all(encoded.as_bytes()).await?;
                stdout.write_all(b"\n").await?;
                stdout.flush().await?;
            }
        }
        Ok(())
    }

    /// Handles a single JSON-RPC 2.0 message. Returns `None` for notifications (no `id`).
    pub async fn handle_request(&self, req: JsonRpcRequest) -> Option<JsonRpcResponse> {
        let is_notification = req.id.is_none();
        let id = req.id.unwrap_or(Value::Null);

        match req.method.as_str() {
            "initialize" => {
                let client_protocol = req
                    .params
                    .as_ref()
                    .and_then(|p| p.get("protocolVersion"))
                    .and_then(|v| v.as_str())
                    .unwrap_or(MCP_PROTOCOL_VERSION);
                Some(JsonRpcResponse::ok(
                    id,
                    json!({
                        "protocolVersion": client_protocol,
                        "capabilities": {
                            "tools": { "listChanged": false }
                        },
                        "serverInfo": {
                            "name": "wordbridge-coach",
                            "version": env!("CARGO_PKG_VERSION")
                        }
                    }),
                ))
            }
            "notifications/initialized" | "initialized" => {
                if is_notification {
                    None
                } else {
                    Some(JsonRpcResponse::ok(id, json!({})))
                }
            }
            "ping" => Some(JsonRpcResponse::ok(id, json!({}))),
            "tools/list" => Some(JsonRpcResponse::ok(
                id,
                json!({ "tools": mcp_tool_definitions() }),
            )),
            "tools/call" => {
                let params = req.params.unwrap_or_else(|| json!({}));
                let Some(tool_name) = params.get("name").and_then(|v| v.as_str()) else {
                    return Some(JsonRpcResponse::err(
                        id,
                        -32602,
                        "Missing required 'name' parameter in tools/call",
                        None,
                    ));
                };
                let arguments = params
                    .get("arguments")
                    .cloned()
                    .unwrap_or_else(|| json!({}));
                Some(self.execute_tool_call(id, tool_name, arguments).await)
            }
            other => {
                if is_notification {
                    None
                } else {
                    Some(JsonRpcResponse::err(
                        id,
                        -32601,
                        format!("Method not found: {other}"),
                        None,
                    ))
                }
            }
        }
    }

    async fn execute_tool_call(
        &self,
        id: Value,
        tool_name: &str,
        arguments: Value,
    ) -> JsonRpcResponse {
        let started = Instant::now();
        let propose_only = arguments
            .get("propose_only")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let idempotency_key = arguments
            .get("idempotency_key")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from);

        // Fail-closed capability policy check from `wb_core::policy` + v2.1 allowlist additions.
        match evaluate_mcp_tool_policy(tool_name, propose_only, self.assistant_origin) {
            PolicyDecision::Deny { reason } => {
                let _ = record_mcp_audit(
                    &self.db,
                    RecordMcpAuditInput {
                        idempotency_key,
                        profile_id: None,
                        tool_name: tool_name.to_string(),
                        arguments,
                        result: json!({ "denied": true, "reason": reason }),
                        ok: false,
                        latency_ms: started.elapsed().as_millis() as i64,
                    },
                );
                return JsonRpcResponse::err(id, -32001, reason, None);
            }
            PolicyDecision::RequireApproval { reason } => {
                let _ = record_mcp_audit(
                    &self.db,
                    RecordMcpAuditInput {
                        idempotency_key,
                        profile_id: None,
                        tool_name: tool_name.to_string(),
                        arguments,
                        result: json!({ "requires_approval": true, "reason": reason }),
                        ok: false,
                        latency_ms: started.elapsed().as_millis() as i64,
                    },
                );
                return JsonRpcResponse::err(
                    id,
                    -32002,
                    reason,
                    Some(json!({ "requires_approval": true, "hint": "Pass propose_only=true to create an approval proposal." })),
                );
            }
            PolicyDecision::Allow { .. } => {}
        }

        // Idempotency replay check.
        if let Some(ref key) = idempotency_key {
            if let Ok(Some(existing)) = get_mcp_audit_by_idempotency_key(&self.db, key) {
                return wrap_mcp_tool_result(id, existing.result, !existing.ok);
            }
        }

        let profile_id_opt = arguments
            .get("profile_id")
            .and_then(|v| v.as_str())
            .map(String::from);

        let dispatch = self.dispatch_tool(tool_name, &arguments, propose_only).await;
        let latency_ms = started.elapsed().as_millis() as i64;

        match dispatch {
            Ok((resolved_profile_id, payload)) => {
                let _ = record_mcp_audit(
                    &self.db,
                    RecordMcpAuditInput {
                        idempotency_key,
                        profile_id: resolved_profile_id.or(profile_id_opt),
                        tool_name: tool_name.to_string(),
                        arguments,
                        result: payload.clone(),
                        ok: true,
                        latency_ms,
                    },
                );
                wrap_mcp_tool_result(id, payload, false)
            }
            Err(err_msg) => {
                let err_val = json!({ "error": err_msg });
                let _ = record_mcp_audit(
                    &self.db,
                    RecordMcpAuditInput {
                        idempotency_key,
                        profile_id: profile_id_opt,
                        tool_name: tool_name.to_string(),
                        arguments,
                        result: err_val.clone(),
                        ok: false,
                        latency_ms,
                    },
                );
                wrap_mcp_tool_result(id, err_val, true)
            }
        }
    }

    async fn dispatch_tool(
        &self,
        tool_name: &str,
        args: &Value,
        propose_only: bool,
    ) -> Result<(Option<String>, Value), String> {
        let req_profile = args.get("profile_id").and_then(|v| v.as_str());

        match tool_name {
            "get_learner_snapshot" => {
                let pid = resolve_profile_id(&self.db, req_profile).map_err(|e| e.to_string())?;
                let profile = get_profile(&self.db, &pid).map_err(|e| e.to_string())?;
                let today = get_today_summary(&self.db, &pid).map_err(|e| e.to_string())?;
                let progress = get_progress_report(&self.db, &pid, 30).map_err(|e| e.to_string())?;
                Ok((
                    Some(pid),
                    json!({
                        "profile": profile,
                        "today": today,
                        "cefr_breakdown": progress.cefr_breakdown,
                        "curriculum_coverage": progress.curriculum_coverage,
                    }),
                ))
            }
            "get_due_queue" => {
                let pid = resolve_profile_id(&self.db, req_profile).map_err(|e| e.to_string())?;
                let limit = args
                    .get("limit")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(15)
                    .clamp(1, 50) as usize;
                let domain = args.get("domain").and_then(|v| v.as_str());
                let items =
                    get_due_queue(&self.db, &pid, domain, limit).map_err(|e| e.to_string())?;
                Ok((Some(pid), json!({ "count": items.len(), "items": items })))
            }
            "get_weak_words" => {
                let pid = resolve_profile_id(&self.db, req_profile).map_err(|e| e.to_string())?;
                let limit = args
                    .get("limit")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(10)
                    .clamp(1, 50) as usize;
                let items = get_weak_words(&self.db, &pid, limit).map_err(|e| e.to_string())?;
                Ok((Some(pid), json!({ "count": items.len(), "weak_words": items })))
            }
            "get_skill_graph" => {
                let pid = resolve_profile_id(&self.db, req_profile).map_err(|e| e.to_string())?;
                let category = args.get("category").and_then(|v| v.as_str());
                let report = get_progress_report(&self.db, &pid, 90).map_err(|e| e.to_string())?;
                let edges: Vec<_> = report
                    .skill_graph
                    .into_iter()
                    .filter(|e| category.map(|c| e.category == c).unwrap_or(true))
                    .collect();
                Ok((
                    Some(pid),
                    json!({
                        "edges": edges,
                        "competencies": report.competencies,
                    }),
                ))
            }
            "search_lexicon_fts" => {
                let query = args
                    .get("query")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "Missing required 'query' string".to_string())?;
                let cefr = args.get("cefr_level").and_then(|v| v.as_str());
                let domain = args.get("domain").and_then(|v| v.as_str());
                let limit = args
                    .get("limit")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(10)
                    .clamp(1, 50) as usize;
                let hits = search_lexicon_fts(&self.db, query, cefr, domain, limit)
                    .map_err(|e| e.to_string())?;
                Ok((None, json!({ "query": query, "count": hits.len(), "hits": hits })))
            }
            "get_calibration_report" => {
                let pid = resolve_profile_id(&self.db, req_profile).map_err(|e| e.to_string())?;
                let days = args
                    .get("days")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(90)
                    .clamp(7, 365);
                let report =
                    get_progress_report(&self.db, &pid, days).map_err(|e| e.to_string())?;
                Ok((
                    Some(pid),
                    json!({
                        "days": days,
                        "calibration": report.calibration,
                    }),
                ))
            }
            "list_missions" => {
                let pid = resolve_profile_id(&self.db, req_profile).map_err(|e| e.to_string())?;
                let cefr = args.get("cefr_level").and_then(|v| v.as_str());
                let domain = args.get("domain").and_then(|v| v.as_str());
                let missions =
                    list_missions(&self.db, &pid, cefr, domain).map_err(|e| e.to_string())?;
                Ok((Some(pid), json!({ "missions": missions })))
            }
            "build_custom_session" => {
                let pid = resolve_profile_id(&self.db, req_profile).map_err(|e| e.to_string())?;
                let focus = args
                    .get("focus")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "Missing required 'focus' string".to_string())?;
                let card_count = args
                    .get("card_count")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(10)
                    .clamp(3, 30) as usize;
                let include_speaking = args
                    .get("include_speaking")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);

                let queue = get_study_next(
                    &self.db,
                    &StudyNextRequest {
                        profile_id: pid.clone(),
                        mode: StudyMode::Auto,
                        mission_id: None,
                        custom_session_id: None,
                        last_sentence_id: None,
                        limit: card_count,
                    },
                )
                .map_err(|e| e.to_string())?;
                let card_ids: Vec<String> = queue.items.iter().map(|i| i.card_id.clone()).collect();

                if propose_only || self.assistant_origin {
                    let thread_id = ensure_mcp_thread(&self.db, &pid)?;
                    let proposal = create_proposal(
                        &self.db,
                        CreateProposalInput {
                            thread_id,
                            message_id: None,
                            profile_id: pid.clone(),
                            proposal_type: "custom_session".to_string(),
                            title: format!("Custom Session: {focus}"),
                            summary: format!(
                                "Curated {} cards focused on '{focus}' (speaking={include_speaking}).",
                                card_ids.len()
                            ),
                            payload: json!({
                                "focus": focus,
                                "card_ids": card_ids,
                                "include_speaking": include_speaking,
                            }),
                        },
                    )
                    .map_err(|e| e.to_string())?;
                    Ok((
                        Some(pid),
                        json!({
                            "status": "proposed",
                            "proposal": proposal,
                            "card_ids": card_ids,
                        }),
                    ))
                } else {
                    let session_id = create_custom_session(&self.db, &pid, focus, &card_ids)
                        .map_err(|e| e.to_string())?;
                    Ok((
                        Some(pid),
                        json!({
                            "custom_session_id": session_id,
                            "focus": focus,
                            "include_speaking": include_speaking,
                            "card_ids": card_ids,
                        }),
                    ))
                }
            }
            "create_study_mission" => {
                let pid = resolve_profile_id(&self.db, req_profile).map_err(|e| e.to_string())?;
                let title = required_str(args, "title")?;
                let description = required_str(args, "description")?;
                let cefr_level = required_str(args, "cefr_level")?;
                let domain = required_str(args, "domain")?;
                let target_lemmas: Vec<String> = args
                    .get("target_lemmas")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|x| x.as_str().map(String::from))
                            .collect()
                    })
                    .unwrap_or_default();
                if target_lemmas.is_empty() {
                    return Err("Missing required non-empty 'target_lemmas' array".to_string());
                }

                if propose_only {
                    let thread_id = ensure_mcp_thread(&self.db, &pid)?;
                    let proposal = create_proposal(
                        &self.db,
                        CreateProposalInput {
                            thread_id,
                            message_id: None,
                            profile_id: pid.clone(),
                            proposal_type: "create_mission".to_string(),
                            title: title.to_string(),
                            summary: description.to_string(),
                            payload: json!({
                                "title": title,
                                "description": description,
                                "cefr_level": cefr_level,
                                "domain": domain,
                                "target_lemmas": target_lemmas,
                            }),
                        },
                    )
                    .map_err(|e| e.to_string())?;
                    Ok((Some(pid), json!({ "status": "proposed", "proposal": proposal })))
                } else {
                    let mission = create_mission(
                        &self.db,
                        CreateMissionInput {
                            profile_id: Some(pid.clone()),
                            title: title.to_string(),
                            description: description.to_string(),
                            cefr_level: cefr_level.to_string(),
                            domain: domain.to_string(),
                            target_lemmas,
                            total_steps: 4,
                        },
                    )
                    .map_err(|e| e.to_string())?;
                    Ok((Some(pid), json!({ "mission": mission })))
                }
            }
            "import_reading_text" => {
                let pid = resolve_profile_id(&self.db, req_profile).map_err(|e| e.to_string())?;
                let title = required_str(args, "title")?;
                let body = required_str(args, "body")?;
                let cefr_level = args
                    .get("cefr_level")
                    .and_then(|v| v.as_str())
                    .unwrap_or("A2");
                let domain = args
                    .get("domain")
                    .and_then(|v| v.as_str())
                    .unwrap_or("general");
                let glossary: HashMap<String, String> = args
                    .get("glossary")
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                    .unwrap_or_default();

                if propose_only {
                    let thread_id = ensure_mcp_thread(&self.db, &pid)?;
                    let proposal = create_proposal(
                        &self.db,
                        CreateProposalInput {
                            thread_id,
                            message_id: None,
                            profile_id: pid.clone(),
                            proposal_type: "reading_import".to_string(),
                            title: title.to_string(),
                            summary: format!("Import reading passage ({cefr_level} / {domain})"),
                            payload: json!({
                                "title": title,
                                "body": body,
                                "cefr_level": cefr_level,
                                "domain": domain,
                                "glossary": glossary,
                            }),
                        },
                    )
                    .map_err(|e| e.to_string())?;
                    Ok((Some(pid), json!({ "status": "proposed", "proposal": proposal })))
                } else {
                    let reading = create_reading(
                        &self.db,
                        CreateReadingInput {
                            profile_id: Some(pid.clone()),
                            title: title.to_string(),
                            cefr_level: cefr_level.to_string(),
                            domain: domain.to_string(),
                            body: body.to_string(),
                            glossary,
                            source: "imported".to_string(),
                        },
                    )
                    .map_err(|e| e.to_string())?;

                    // Compute i+1 analysis for the imported text.
                    let words: Vec<String> = reading
                        .body
                        .split(|c: char| !c.is_ascii_alphabetic())
                        .filter(|w| !w.is_empty())
                        .map(|w| w.to_ascii_lowercase())
                        .collect();
                    let statuses = get_learner_lemma_statuses(&self.db, &pid, &words)
                        .map_err(|e| e.to_string())?;
                    let mut known = HashSet::new();
                    let mut learning = HashSet::new();
                    for (lemma, st) in statuses {
                        match st.status.as_str() {
                            "known" => {
                                known.insert(lemma);
                            }
                            "learning" => {
                                learning.insert(lemma);
                            }
                            _ => {}
                        }
                    }
                    let analysis = analyze_reading_text(&reading.body, &known, &learning);
                    Ok((
                        Some(pid),
                        json!({
                            "reading": reading,
                            "known_ratio": analysis.known_ratio,
                            "i_plus_one_score": analysis.i_plus_one_score,
                            "band": analysis.band,
                        }),
                    ))
                }
            }
            "mine_sentence_card" => {
                let pid = resolve_profile_id(&self.db, req_profile).map_err(|e| e.to_string())?;
                let reading_id = args
                    .get("reading_id")
                    .and_then(|v| v.as_str())
                    .map(String::from);
                let sentence_text = required_str(args, "sentence_text")?;
                let target_lemma = required_str(args, "target_lemma")?;
                let pt_br_gloss = required_str(args, "pt_br_gloss")?;
                let translation_pt = required_str(args, "translation_pt")?;

                if propose_only {
                    let thread_id = ensure_mcp_thread(&self.db, &pid)?;
                    let proposal = create_proposal(
                        &self.db,
                        CreateProposalInput {
                            thread_id,
                            message_id: None,
                            profile_id: pid.clone(),
                            proposal_type: "mine_card".to_string(),
                            title: format!("Mine card: {target_lemma}"),
                            summary: format!("Add cloze card for '{target_lemma}' ({pt_br_gloss})."),
                            payload: json!({
                                "reading_id": reading_id,
                                "sentence_text": sentence_text,
                                "target_lemma": target_lemma,
                                "pt_br_gloss": pt_br_gloss,
                                "translation_pt": translation_pt,
                            }),
                        },
                    )
                    .map_err(|e| e.to_string())?;
                    Ok((Some(pid), json!({ "status": "proposed", "proposal": proposal })))
                } else {
                    let mined = mine_sentence_card(
                        &self.db,
                        MineSentenceInput {
                            profile_id: pid.clone(),
                            reading_id,
                            sentence_text: sentence_text.to_string(),
                            target_lemma: target_lemma.to_string(),
                            pt_br_gloss: pt_br_gloss.to_string(),
                            translation_pt: translation_pt.to_string(),
                        },
                    )
                    .map_err(|e| e.to_string())?;
                    Ok((Some(pid), json!(mined)))
                }
            }
            "propose_sentence_variants" => {
                let pid = resolve_profile_id(&self.db, req_profile).map_err(|e| e.to_string())?;
                let lemma = required_str(args, "lemma")?;
                let cefr_level = args
                    .get("cefr_level")
                    .and_then(|v| v.as_str())
                    .unwrap_or("A2");
                let domain = args
                    .get("domain")
                    .and_then(|v| v.as_str())
                    .unwrap_or("everyday");
                let count = args
                    .get("count")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(3)
                    .clamp(1, 5) as usize;

                let templates = [
                    (
                        format!("Please check the {lemma} before our afternoon meeting."),
                        format!("Por favor, verifique {lemma} antes da nossa reunião da tarde."),
                    ),
                    (
                        format!("We need a clear {lemma} to finish this task on time."),
                        format!("Precisamos de {lemma} claro para terminar esta tarefa no prazo."),
                    ),
                    (
                        format!("She shared an updated {lemma} with the team this morning."),
                        format!("Ela compartilhou {lemma} atualizado com o time hoje de manhã."),
                    ),
                    (
                        format!("Can you review the {lemma} while I prepare the notes?"),
                        format!("Você pode revisar {lemma} enquanto eu preparo as anotações?"),
                    ),
                    (
                        format!("Every weekday we discuss the {lemma} during our quick check-in."),
                        format!("Todo dia útil discutimos {lemma} durante nosso check-in rápido."),
                    ),
                ];

                let variants: Vec<Value> = templates
                    .iter()
                    .take(count)
                    .map(|(en, pt)| {
                        json!({
                            "text_en": en,
                            "text_pt": pt,
                            "cloze_target": lemma,
                            "cefr_level": cefr_level,
                            "domain": domain,
                        })
                    })
                    .collect();

                let thread_id = ensure_mcp_thread(&self.db, &pid)?;
                let proposal = create_proposal(
                    &self.db,
                    CreateProposalInput {
                        thread_id,
                        message_id: None,
                        profile_id: pid.clone(),
                        proposal_type: "sentence_variants".to_string(),
                        title: format!("Sentence variants for '{lemma}'"),
                        summary: format!(
                            "Generated {count} contextual {cefr_level} variants in domain '{domain}'."
                        ),
                        payload: json!({
                            "lemma": lemma,
                            "cefr_level": cefr_level,
                            "domain": domain,
                            "variants": variants,
                        }),
                    },
                )
                .map_err(|e| e.to_string())?;

                Ok((
                    Some(pid),
                    json!({
                        "status": "proposed",
                        "proposal": proposal,
                        "variants": variants,
                    }),
                ))
            }
            "get_four_strands_balance" => {
                let pid = resolve_profile_id(&self.db, req_profile).map_err(|e| e.to_string())?;
                let days = args
                    .get("days")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(7)
                    .clamp(1, 365) as u32;
                let balance =
                    get_four_strands_balance(&self.db, &pid, days).map_err(|e| e.to_string())?;
                Ok((
                    Some(pid),
                    serde_json::to_value(balance).unwrap_or_else(|_| json!({})),
                ))
            }
            "generate_i_plus_1_story" => {
                let pid = resolve_profile_id(&self.db, req_profile).map_err(|e| e.to_string())?;
                let profile = get_profile(&self.db, &pid).map_err(|e| e.to_string())?;
                let cefr_level = args
                    .get("cefr_level")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or(&profile.cefr_target)
                    .to_string();
                let domain = args
                    .get("domain")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("everyday")
                    .to_string();
                let topic = args
                    .get("topic")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from);

                let mut target_lemmas: Vec<StoryTargetLemma> = Vec::new();
                let mut seen: HashSet<String> = HashSet::new();
                if let Ok(weak) = get_weak_words(&self.db, &pid, 6) {
                    for w in weak {
                        if seen.insert(w.lemma.to_ascii_lowercase()) {
                            target_lemmas.push(StoryTargetLemma {
                                lemma: w.lemma,
                                pt_br_gloss: w.pt_br_gloss,
                            });
                        }
                    }
                }
                if target_lemmas.len() < 8 {
                    if let Ok(due) = get_due_queue(&self.db, &pid, None, 8) {
                        for d in due {
                            if target_lemmas.len() >= 8 {
                                break;
                            }
                            if seen.insert(d.lemma.to_ascii_lowercase()) {
                                target_lemmas.push(StoryTargetLemma {
                                    lemma: d.lemma,
                                    pt_br_gloss: d.pt_br_gloss,
                                });
                            }
                        }
                    }
                }
                if target_lemmas.len() < 5 {
                    if let Ok(queue) = get_study_next(
                        &self.db,
                        &StudyNextRequest {
                            profile_id: pid.clone(),
                            mode: StudyMode::All,
                            mission_id: None,
                            custom_session_id: None,
                            last_sentence_id: None,
                            limit: 8,
                        },
                    ) {
                        for item in queue.items {
                            if target_lemmas.len() >= 8 {
                                break;
                            }
                            if seen.insert(item.lemma.to_ascii_lowercase()) {
                                target_lemmas.push(StoryTargetLemma {
                                    lemma: item.lemma,
                                    pt_br_gloss: item.pt_br_gloss,
                                });
                            }
                        }
                    }
                }

                let story_req = GenerateStoryRequest {
                    cefr_level,
                    domain,
                    topic,
                    target_lemmas,
                    provider_override: args
                        .get("provider")
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from),
                };
                let generated = if let Some(ai) = &self.ai {
                    ai.generate_i_plus_1_story(&story_req).await
                } else {
                    build_mock_i_plus_1_story(&story_req)
                };

                if propose_only {
                    let thread_id = ensure_mcp_thread(&self.db, &pid)?;
                    let proposal = create_proposal(
                        &self.db,
                        CreateProposalInput {
                            thread_id,
                            message_id: None,
                            profile_id: pid.clone(),
                            proposal_type: "reading_import".to_string(),
                            title: generated.title.clone(),
                            summary: generated.rationale_pt.clone(),
                            payload: json!({
                                "title": generated.title,
                                "cefr_level": generated.cefr_level,
                                "domain": generated.domain,
                                "body": generated.body,
                                "glossary": generated.glossary,
                                "target_lemmas_used": generated.target_lemmas_used,
                            }),
                        },
                    )
                    .map_err(|e| e.to_string())?;
                    Ok((
                        Some(pid),
                        json!({
                            "status": "proposed",
                            "proposal": proposal,
                            "target_lemmas_used": generated.target_lemmas_used,
                        }),
                    ))
                } else {
                    let saved = create_reading(
                        &self.db,
                        CreateReadingInput {
                            profile_id: Some(pid.clone()),
                            title: generated.title,
                            cefr_level: generated.cefr_level,
                            domain: generated.domain,
                            body: generated.body,
                            glossary: generated.glossary,
                            source: "ai_i_plus_1".to_string(),
                        },
                    )
                    .map_err(|e| e.to_string())?;

                    let mut lookup = Vec::new();
                    let mut seen_w = HashSet::new();
                    for raw_w in saved.body.split(|c: char| !c.is_ascii_alphabetic()) {
                        if raw_w.is_empty() {
                            continue;
                        }
                        let lower = raw_w.to_ascii_lowercase();
                        let lem = simple_lemma(&lower);
                        if seen_w.insert(lower.clone()) {
                            lookup.push(lower);
                        }
                        if seen_w.insert(lem.clone()) {
                            lookup.push(lem);
                        }
                    }
                    let statuses = get_learner_lemma_statuses(&self.db, &pid, &lookup)
                        .map_err(|e| e.to_string())?;
                    let mut known = HashSet::new();
                    let mut learning = HashSet::new();
                    for (lemma, st) in statuses {
                        match st.status.as_str() {
                            "known" => {
                                known.insert(lemma);
                            }
                            "learning" => {
                                learning.insert(lemma);
                            }
                            _ => {}
                        }
                    }
                    let analysis = analyze_reading_text(&saved.body, &known, &learning);
                    let est_secs = ((saved.word_count as f64) / 150.0 * 60.0).clamp(45.0, 300.0);
                    let _ = log_strand_activity(
                        &self.db,
                        &pid,
                        Strand::MeaningInput,
                        est_secs,
                        "mcp_generate_i_plus_1",
                    );
                    let coverage_pct = (analysis.comprehensibility_pct * 10.0).round() / 10.0;
                    Ok((
                        Some(pid),
                        json!({
                            "reading": saved,
                            "woven_lemmas": generated.target_lemmas_used,
                            "target_lemmas_used": generated.target_lemmas_used,
                            "coverage_pct": coverage_pct,
                            "provider": generated.provider,
                            "rationale_pt": generated.rationale_pt,
                            "chunks": analysis.chunks,
                        }),
                    ))
                }
            }
            other => Err(format!("Unsupported tool '{other}'")),
        }
    }
}

fn required_str<'a>(args: &'a Value, key: &str) -> Result<&'a str, String> {
    args.get(key)
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("Missing required '{key}' string"))
}

fn ensure_mcp_thread(db: &Database, profile_id: &str) -> Result<String, String> {
    let threads = list_threads(db, profile_id).map_err(|e| e.to_string())?;
    if let Some(first) = threads.first() {
        return Ok(first.id.clone());
    }
    let created = create_thread(
        db,
        CreateThreadInput {
            profile_id: profile_id.to_string(),
            title: "MCP Coach Proposals".to_string(),
            context: json!({ "source": "mcp" }),
        },
    )
    .map_err(|e| e.to_string())?;
    Ok(created.id)
}

fn wrap_mcp_tool_result(id: Value, payload: Value, is_error: bool) -> JsonRpcResponse {
    let text = serde_json::to_string_pretty(&payload).unwrap_or_else(|_| "{}".to_string());
    JsonRpcResponse::ok(
        id,
        json!({
            "content": [{ "type": "text", "text": text }],
            "structuredContent": payload,
            "isError": is_error
        }),
    )
}

/// Fail-closed policy wrapper extending `wb_core::policy::evaluate_tool_policy` with v2.1 tools.
fn evaluate_mcp_tool_policy(
    tool_name: &str,
    propose_only: bool,
    assistant_origin: bool,
) -> PolicyDecision {
    match tool_name {
        "get_four_strands_balance" => PolicyDecision::Allow {
            capability: CapabilityClass::Read,
        },
        "generate_i_plus_1_story" => {
            if propose_only {
                PolicyDecision::Allow {
                    capability: CapabilityClass::LocalProposal,
                }
            } else if assistant_origin {
                PolicyDecision::RequireApproval {
                    reason: format!(
                        "Tool '{tool_name}' mutates local learner state and requires user approval."
                    ),
                }
            } else {
                PolicyDecision::Allow {
                    capability: CapabilityClass::LocalWrite,
                }
            }
        }
        _ => evaluate_tool_policy(tool_name, propose_only, assistant_origin),
    }
}

/// Returns the 14 allowlisted MCP tool definitions matching `docs/V2_CONTRACTS.md §3.1` (v2.1).
pub fn mcp_tool_definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "get_learner_snapshot",
            "description": "Profile settings, due/new counts, streak, retention, active mission, and CEFR summary.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "profile_id": { "type": "string" }
                }
            }
        }),
        json!({
            "name": "get_due_queue",
            "description": "Ordered list of due FSRS cards with lemma, gloss, due_at, stability, and difficulty.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "profile_id": { "type": "string" },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 50, "default": 15 },
                    "domain": { "type": "string" }
                }
            }
        }),
        json!({
            "name": "get_weak_words",
            "description": "Highest-lapse and lowest-retrievability lexicon entries with error counts.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "profile_id": { "type": "string" },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 50, "default": 10 }
                }
            }
        }),
        json!({
            "name": "get_skill_graph",
            "description": "Skill edges with mastery_score, exposure_count, error_count, and 18 CEFR competencies.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "profile_id": { "type": "string" },
                    "category": { "type": "string", "enum": ["lexicon", "grammar", "domain", "speech"] }
                }
            }
        }),
        json!({
            "name": "search_lexicon_fts",
            "description": "Ranked FTS5 matches from lexicon_fts joined with lexicon_entries.",
            "inputSchema": {
                "type": "object",
                "required": ["query"],
                "properties": {
                    "query": { "type": "string" },
                    "cefr_level": { "type": "string" },
                    "domain": { "type": "string" },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 50, "default": 10 }
                }
            }
        }),
        json!({
            "name": "get_calibration_report",
            "description": "Target vs observed retention, Brier/RMSE bins, log-loss, and sample size.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "profile_id": { "type": "string" },
                    "days": { "type": "integer", "minimum": 7, "maximum": 365, "default": 90 }
                }
            }
        }),
        json!({
            "name": "list_missions",
            "description": "Communicative missions with per-profile mission_progress.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "profile_id": { "type": "string" },
                    "cefr_level": { "type": "string" },
                    "domain": { "type": "string" }
                }
            }
        }),
        json!({
            "name": "build_custom_session",
            "description": "Curated session plan (card IDs + rationale); creates custom_session proposal when called from assistant.",
            "inputSchema": {
                "type": "object",
                "required": ["focus"],
                "properties": {
                    "profile_id": { "type": "string" },
                    "focus": { "type": "string" },
                    "card_count": { "type": "integer", "minimum": 3, "maximum": 30, "default": 10 },
                    "cefr_level": { "type": "string" },
                    "include_speaking": { "type": "boolean" },
                    "propose_only": { "type": "boolean" }
                }
            }
        }),
        json!({
            "name": "create_study_mission",
            "description": "Creates a custom mission (or pending create_mission proposal when propose_only=true).",
            "inputSchema": {
                "type": "object",
                "required": ["title", "description", "cefr_level", "domain", "target_lemmas"],
                "properties": {
                    "profile_id": { "type": "string" },
                    "title": { "type": "string" },
                    "description": { "type": "string" },
                    "cefr_level": { "type": "string" },
                    "domain": { "type": "string" },
                    "target_lemmas": { "type": "array", "items": { "type": "string" } },
                    "propose_only": { "type": "boolean" }
                }
            }
        }),
        json!({
            "name": "import_reading_text",
            "description": "Imports an English reading passage and returns i+1 coverage analysis (or pending reading_import proposal).",
            "inputSchema": {
                "type": "object",
                "required": ["title", "body"],
                "properties": {
                    "profile_id": { "type": "string" },
                    "title": { "type": "string" },
                    "body": { "type": "string" },
                    "cefr_level": { "type": "string" },
                    "domain": { "type": "string" },
                    "glossary": { "type": "object", "additionalProperties": { "type": "string" } },
                    "propose_only": { "type": "boolean" }
                }
            }
        }),
        json!({
            "name": "mine_sentence_card",
            "description": "Creates a mined sentence and FSRS card (or pending mine_card proposal when propose_only=true).",
            "inputSchema": {
                "type": "object",
                "required": ["sentence_text", "target_lemma", "pt_br_gloss", "translation_pt"],
                "properties": {
                    "profile_id": { "type": "string" },
                    "reading_id": { "type": "string" },
                    "sentence_text": { "type": "string" },
                    "target_lemma": { "type": "string" },
                    "pt_br_gloss": { "type": "string" },
                    "translation_pt": { "type": "string" },
                    "propose_only": { "type": "boolean" }
                }
            }
        }),
        json!({
            "name": "propose_sentence_variants",
            "description": "Generates contextual cloze/example sentence variants as a pending sentence_variants proposal.",
            "inputSchema": {
                "type": "object",
                "required": ["lemma"],
                "properties": {
                    "profile_id": { "type": "string" },
                    "lemma": { "type": "string" },
                    "cefr_level": { "type": "string" },
                    "count": { "type": "integer", "minimum": 1, "maximum": 5, "default": 3 },
                    "domain": { "type": "string" }
                }
            }
        }),
        json!({
            "name": "get_four_strands_balance",
            "description": "Computes Paul Nation's Four Strands 25/25/25/25 balance over the requested window (default 7 days).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "profile_id": { "type": "string" },
                    "days": { "type": "integer", "minimum": 1, "maximum": 365, "default": 7 }
                }
            }
        }),
        json!({
            "name": "generate_i_plus_1_story",
            "description": "Generates and persists a personalized ~120-word i+1 reading passage weaving 5-8 due/weak FSRS lemmas (or pending reading_import proposal when propose_only=true).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "profile_id": { "type": "string" },
                    "cefr_level": { "type": "string" },
                    "domain": { "type": "string" },
                    "topic": { "type": "string" },
                    "propose_only": { "type": "boolean" }
                }
            }
        }),
    ]
}
