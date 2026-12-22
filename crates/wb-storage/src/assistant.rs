//! Assistant threads, messages (`wb-visual` JSON blocks), proposals (`approve`/`reject`),
//! and MCP audit receipts with idempotency keys.

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::db::{new_id, now_iso, Database};
use crate::error::{Result, StorageError};
use crate::progress::{create_mission, CreateMissionInput};
use crate::readings::{create_reading, mine_sentence_card, CreateReadingInput, MineSentenceInput};
use crate::study::create_custom_session;

/// Assistant conversation thread (`assistant_threads`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssistantThread {
    pub id: String,
    pub profile_id: String,
    pub title: String,
    pub context: serde_json::Value,
    pub created_at: String,
    pub updated_at: String,
}

/// Assistant message (`assistant_messages`) with structured `wb-visual` JSON blocks & tool calls.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssistantMessage {
    pub id: String,
    pub thread_id: String,
    pub role: String,
    pub content: String,
    pub visual_blocks: Vec<serde_json::Value>,
    pub tool_calls: Vec<serde_json::Value>,
    pub model: Option<String>,
    pub latency_ms: i64,
    pub created_at: String,
}

/// Pending or resolved proposal (`assistant_proposals`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssistantProposal {
    pub id: String,
    pub thread_id: String,
    pub message_id: Option<String>,
    pub profile_id: String,
    pub proposal_type: String,
    pub title: String,
    pub summary: String,
    pub payload: serde_json::Value,
    pub status: String,
    pub resolved_at: Option<String>,
    pub created_at: String,
}

/// Thread detail payload (`GET /api/v1/assistant/threads/{id}`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ThreadDetail {
    pub thread: AssistantThread,
    pub messages: Vec<AssistantMessage>,
    pub proposals: Vec<AssistantProposal>,
}

/// Input for creating a thread (`POST /api/v1/assistant/threads`).
#[derive(Debug, Clone, Deserialize)]
pub struct CreateThreadInput {
    pub profile_id: String,
    pub title: String,
    #[serde(default)]
    pub context: serde_json::Value,
}

/// Input for appending a message to a thread.
#[derive(Debug, Clone, Deserialize)]
pub struct AppendMessageInput {
    pub thread_id: String,
    pub role: String,
    pub content: String,
    #[serde(default)]
    pub visual_blocks: Vec<serde_json::Value>,
    #[serde(default)]
    pub tool_calls: Vec<serde_json::Value>,
    pub model: Option<String>,
    #[serde(default)]
    pub latency_ms: i64,
}

/// Input for creating a pending proposal.
#[derive(Debug, Clone, Deserialize)]
pub struct CreateProposalInput {
    pub thread_id: String,
    pub message_id: Option<String>,
    pub profile_id: String,
    pub proposal_type: String,
    pub title: String,
    pub summary: String,
    pub payload: serde_json::Value,
}

/// Result of approving or rejecting a proposal.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResolveProposalResult {
    pub proposal_id: String,
    pub status: String,
    pub applied_result: Option<serde_json::Value>,
    pub resolved_at: String,
}

/// MCP audit receipt (`mcp_audit_logs`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpAuditReceipt {
    pub id: String,
    pub idempotency_key: Option<String>,
    pub profile_id: Option<String>,
    pub tool_name: String,
    pub arguments: serde_json::Value,
    pub result: serde_json::Value,
    pub ok: bool,
    pub latency_ms: i64,
    pub created_at: String,
}

/// Input for recording an MCP audit receipt.
#[derive(Debug, Clone)]
pub struct RecordMcpAuditInput {
    pub idempotency_key: Option<String>,
    pub profile_id: Option<String>,
    pub tool_name: String,
    pub arguments: serde_json::Value,
    pub result: serde_json::Value,
    pub ok: bool,
    pub latency_ms: i64,
}

// =============================================================================
// Threads & Messages
// =============================================================================

/// List assistant threads for a profile ordered by most recently updated.
pub fn list_threads(db: &Database, profile_id: &str) -> Result<Vec<AssistantThread>> {
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, profile_id, title, context_json, created_at, updated_at
             FROM assistant_threads
             WHERE profile_id = ?1
             ORDER BY updated_at DESC",
        )?;
        let rows = stmt.query_map([profile_id], row_to_thread)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    })
}

/// Create a new assistant thread.
pub fn create_thread(db: &Database, input: CreateThreadInput) -> Result<AssistantThread> {
    let title = input.title.trim();
    if title.is_empty() {
        return Err(StorageError::Validation(
            "Thread title must not be empty".to_string(),
        ));
    }
    let id = new_id("thr");
    let now = now_iso();
    let context_val = if input.context.is_null() {
        serde_json::json!({})
    } else {
        input.context
    };
    let context_json = serde_json::to_string(&context_val)?;

    db.with_tx(|tx| {
        tx.execute(
            "INSERT INTO assistant_threads
             (id, profile_id, title, context_json, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
            params![id, input.profile_id, title, context_json, now],
        )?;
        Ok(())
    })?;

    Ok(AssistantThread {
        id,
        profile_id: input.profile_id,
        title: title.to_string(),
        context: context_val,
        created_at: now.clone(),
        updated_at: now,
    })
}

/// Fetch a thread along with its ordered messages and proposals.
pub fn get_thread_detail(db: &Database, thread_id: &str) -> Result<ThreadDetail> {
    db.with_conn(|conn| {
        let thread = conn
            .query_row(
                "SELECT id, profile_id, title, context_json, created_at, updated_at
                 FROM assistant_threads WHERE id = ?1",
                [thread_id],
                row_to_thread,
            )
            .optional()?
            .ok_or_else(|| StorageError::NotFound(format!("Thread {thread_id} not found")))?;

        let mut msg_stmt = conn.prepare(
            "SELECT id, thread_id, role, content, visual_blocks_json, tool_calls_json,
                    model, latency_ms, created_at
             FROM assistant_messages
             WHERE thread_id = ?1
             ORDER BY created_at ASC, rowid ASC",
        )?;
        let messages = msg_stmt
            .query_map([thread_id], row_to_message)?
            .collect::<rusqlite::Result<Vec<_>>>()?;

        let mut prop_stmt = conn.prepare(
            "SELECT id, thread_id, message_id, profile_id, proposal_type, title, summary,
                    payload_json, status, resolved_at, created_at
             FROM assistant_proposals
             WHERE thread_id = ?1
             ORDER BY created_at ASC, rowid ASC",
        )?;
        let proposals = prop_stmt
            .query_map([thread_id], row_to_proposal)?
            .collect::<rusqlite::Result<Vec<_>>>()?;

        Ok(ThreadDetail {
            thread,
            messages,
            proposals,
        })
    })
}

/// Delete a thread (cascades messages and proposals).
pub fn delete_thread(db: &Database, thread_id: &str) -> Result<bool> {
    let rows =
        db.with_tx(|tx| Ok(tx.execute("DELETE FROM assistant_threads WHERE id = ?1", [thread_id])?))?;
    if rows == 0 {
        return Err(StorageError::NotFound(format!(
            "Thread {thread_id} not found"
        )));
    }
    Ok(true)
}

/// Append a message (supporting `wb-visual` JSON blocks and tool call summaries) to a thread.
pub fn append_message(db: &Database, input: AppendMessageInput) -> Result<AssistantMessage> {
    match input.role.as_str() {
        "user" | "assistant" | "tool" | "system" => {}
        other => {
            return Err(StorageError::Validation(format!(
                "Invalid message role '{other}'"
            )));
        }
    }

    let id = new_id("msg");
    let now = now_iso();
    let visual_json = serde_json::to_string(&input.visual_blocks)?;
    let tool_json = serde_json::to_string(&input.tool_calls)?;

    db.with_tx(|tx| {
        tx.execute(
            "INSERT INTO assistant_messages
             (id, thread_id, role, content, visual_blocks_json, tool_calls_json,
              model, latency_ms, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                id,
                input.thread_id,
                input.role,
                input.content,
                visual_json,
                tool_json,
                input.model,
                input.latency_ms.max(0),
                now,
            ],
        )?;
        tx.execute(
            "UPDATE assistant_threads SET updated_at = ?1 WHERE id = ?2",
            params![now, input.thread_id],
        )?;
        Ok(())
    })?;

    Ok(AssistantMessage {
        id,
        thread_id: input.thread_id,
        role: input.role,
        content: input.content,
        visual_blocks: input.visual_blocks,
        tool_calls: input.tool_calls,
        model: input.model,
        latency_ms: input.latency_ms.max(0),
        created_at: now,
    })
}

// =============================================================================
// Proposals (`create`, `list`, `approve`, `reject`)
// =============================================================================

/// Create a pending assistant proposal.
pub fn create_proposal(db: &Database, input: CreateProposalInput) -> Result<AssistantProposal> {
    match input.proposal_type.as_str() {
        "create_mission" | "mine_card" | "sentence_variants" | "custom_session"
        | "reading_import" => {}
        other => {
            return Err(StorageError::Validation(format!(
                "Invalid proposal_type '{other}'"
            )));
        }
    }

    let id = new_id("prop");
    let now = now_iso();
    let payload_json = serde_json::to_string(&input.payload)?;

    db.with_tx(|tx| {
        tx.execute(
            "INSERT INTO assistant_proposals
             (id, thread_id, message_id, profile_id, proposal_type, title, summary,
              payload_json, status, resolved_at, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'pending', NULL, ?9)",
            params![
                id,
                input.thread_id,
                input.message_id,
                input.profile_id,
                input.proposal_type,
                input.title,
                input.summary,
                payload_json,
                now,
            ],
        )?;
        Ok(())
    })?;

    Ok(AssistantProposal {
        id,
        thread_id: input.thread_id,
        message_id: input.message_id,
        profile_id: input.profile_id,
        proposal_type: input.proposal_type,
        title: input.title,
        summary: input.summary,
        payload: input.payload,
        status: "pending".to_string(),
        resolved_at: None,
        created_at: now,
    })
}

/// List proposals for a profile, optionally filtered by status (`pending`|`approved`|`rejected`).
pub fn list_proposals(
    db: &Database,
    profile_id: &str,
    status: Option<&str>,
) -> Result<Vec<AssistantProposal>> {
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, thread_id, message_id, profile_id, proposal_type, title, summary,
                    payload_json, status, resolved_at, created_at
             FROM assistant_proposals
             WHERE profile_id = ?1 AND (?2 IS NULL OR status = ?2)
             ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map(params![profile_id, status], row_to_proposal)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    })
}

/// Approve a pending proposal and apply its side effect cleanly.
pub fn approve_proposal(db: &Database, proposal_id: &str) -> Result<ResolveProposalResult> {
    let proposal = get_proposal(db, proposal_id)?;
    if proposal.status != "pending" {
        return Err(StorageError::Conflict(format!(
            "Proposal {proposal_id} is already {}",
            proposal.status
        )));
    }

    let applied_result = apply_proposal_payload(db, &proposal)?;
    let now = now_iso();

    db.with_tx(|tx| {
        tx.execute(
            "UPDATE assistant_proposals
             SET status = 'approved', resolved_at = ?1
             WHERE id = ?2 AND status = 'pending'",
            params![now, proposal_id],
        )?;
        Ok(())
    })?;

    Ok(ResolveProposalResult {
        proposal_id: proposal_id.to_string(),
        status: "approved".to_string(),
        applied_result: Some(applied_result),
        resolved_at: now,
    })
}

/// Reject a pending proposal.
pub fn reject_proposal(db: &Database, proposal_id: &str) -> Result<ResolveProposalResult> {
    let proposal = get_proposal(db, proposal_id)?;
    if proposal.status != "pending" {
        return Err(StorageError::Conflict(format!(
            "Proposal {proposal_id} is already {}",
            proposal.status
        )));
    }
    let now = now_iso();
    db.with_tx(|tx| {
        tx.execute(
            "UPDATE assistant_proposals
             SET status = 'rejected', resolved_at = ?1
             WHERE id = ?2 AND status = 'pending'",
            params![now, proposal_id],
        )?;
        Ok(())
    })?;

    Ok(ResolveProposalResult {
        proposal_id: proposal_id.to_string(),
        status: "rejected".to_string(),
        applied_result: None,
        resolved_at: now,
    })
}

fn get_proposal(db: &Database, proposal_id: &str) -> Result<AssistantProposal> {
    db.with_conn(|conn| {
        conn.query_row(
            "SELECT id, thread_id, message_id, profile_id, proposal_type, title, summary,
                    payload_json, status, resolved_at, created_at
             FROM assistant_proposals WHERE id = ?1",
            [proposal_id],
            row_to_proposal,
        )
        .optional()?
        .ok_or_else(|| StorageError::NotFound(format!("Proposal {proposal_id} not found")))
    })
}

fn apply_proposal_payload(
    db: &Database,
    proposal: &AssistantProposal,
) -> Result<serde_json::Value> {
    match proposal.proposal_type.as_str() {
        "create_mission" => {
            let title = proposal
                .payload
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or(&proposal.title)
                .to_string();
            let description = proposal
                .payload
                .get("description")
                .and_then(|v| v.as_str())
                .unwrap_or(&proposal.summary)
                .to_string();
            let cefr_level = proposal
                .payload
                .get("cefr_level")
                .and_then(|v| v.as_str())
                .unwrap_or("A2")
                .to_string();
            let domain = proposal
                .payload
                .get("domain")
                .and_then(|v| v.as_str())
                .unwrap_or("general")
                .to_string();
            let target_lemmas = proposal
                .payload
                .get("target_lemmas")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_str().map(String::from))
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();

            let created = create_mission(
                db,
                CreateMissionInput {
                    profile_id: Some(proposal.profile_id.clone()),
                    title,
                    description,
                    cefr_level,
                    domain,
                    target_lemmas,
                    total_steps: 4,
                },
            )?;
            Ok(serde_json::json!({ "created_id": created.id, "kind": "mission" }))
        }
        "mine_card" => {
            let sentence_text = proposal
                .payload
                .get("sentence_text")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let target_lemma = proposal
                .payload
                .get("target_lemma")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let pt_br_gloss = proposal
                .payload
                .get("pt_br_gloss")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let translation_pt = proposal
                .payload
                .get("translation_pt")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let reading_id = proposal
                .payload
                .get("reading_id")
                .and_then(|v| v.as_str())
                .map(String::from);

            let mined = mine_sentence_card(
                db,
                MineSentenceInput {
                    profile_id: proposal.profile_id.clone(),
                    reading_id,
                    sentence_text,
                    target_lemma,
                    pt_br_gloss,
                    translation_pt,
                },
            )?;
            Ok(serde_json::json!({ "created_id": mined.card_id, "kind": "fsrs_card" }))
        }
        "reading_import" => {
            let title = proposal
                .payload
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or(&proposal.title)
                .to_string();
            let body = proposal
                .payload
                .get("body")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let cefr_level = proposal
                .payload
                .get("cefr_level")
                .and_then(|v| v.as_str())
                .unwrap_or("A2")
                .to_string();
            let domain = proposal
                .payload
                .get("domain")
                .and_then(|v| v.as_str())
                .unwrap_or("general")
                .to_string();
            let glossary = proposal
                .payload
                .get("glossary")
                .and_then(|v| serde_json::from_value(v.clone()).ok())
                .unwrap_or_default();

            let reading = create_reading(
                db,
                CreateReadingInput {
                    profile_id: Some(proposal.profile_id.clone()),
                    title,
                    cefr_level,
                    domain,
                    body,
                    glossary,
                    source: "assistant".to_string(),
                },
            )?;
            Ok(serde_json::json!({ "created_id": reading.id, "kind": "reading" }))
        }
        "custom_session" => {
            let focus = proposal
                .payload
                .get("focus")
                .and_then(|v| v.as_str())
                .unwrap_or(&proposal.title)
                .to_string();
            let card_ids = proposal
                .payload
                .get("card_ids")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_str().map(String::from))
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            let session_id =
                create_custom_session(db, &proposal.profile_id, &focus, &card_ids)?;
            Ok(serde_json::json!({ "created_id": session_id, "kind": "custom_session" }))
        }
        _ => Ok(serde_json::json!({ "acknowledged": true, "kind": proposal.proposal_type })),
    }
}

// =============================================================================
// MCP Audit Receipts & Idempotency Keys
// =============================================================================

/// Record an MCP tool invocation audit receipt (idempotent when `idempotency_key` is repeated).
pub fn record_mcp_audit(db: &Database, input: RecordMcpAuditInput) -> Result<McpAuditReceipt> {
    if let Some(ref key) = input.idempotency_key {
        if let Some(existing) = get_mcp_audit_by_idempotency_key(db, key)? {
            return Ok(existing);
        }
    }

    let id = new_id("mcp");
    let now = now_iso();
    let args_json = serde_json::to_string(&input.arguments)?;
    let res_json = serde_json::to_string(&input.result)?;

    db.with_tx(|tx| {
        tx.execute(
            "INSERT INTO mcp_audit_logs
             (id, idempotency_key, profile_id, tool_name, arguments_json, result_json,
              ok, latency_ms, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                id,
                input.idempotency_key,
                input.profile_id,
                input.tool_name,
                args_json,
                res_json,
                if input.ok { 1 } else { 0 },
                input.latency_ms.max(0),
                now,
            ],
        )?;
        Ok(())
    })?;

    Ok(McpAuditReceipt {
        id,
        idempotency_key: input.idempotency_key,
        profile_id: input.profile_id,
        tool_name: input.tool_name,
        arguments: input.arguments,
        result: input.result,
        ok: input.ok,
        latency_ms: input.latency_ms.max(0),
        created_at: now,
    })
}

/// Look up an existing MCP audit receipt by idempotency key.
pub fn get_mcp_audit_by_idempotency_key(
    db: &Database,
    idempotency_key: &str,
) -> Result<Option<McpAuditReceipt>> {
    db.with_conn(|conn| {
        conn.query_row(
            "SELECT id, idempotency_key, profile_id, tool_name, arguments_json, result_json,
                    ok, latency_ms, created_at
             FROM mcp_audit_logs WHERE idempotency_key = ?1",
            [idempotency_key],
            row_to_mcp_audit,
        )
        .optional()
        .map_err(Into::into)
    })
}

/// List recent MCP audit receipts.
pub fn list_mcp_audits(db: &Database, limit: usize) -> Result<Vec<McpAuditReceipt>> {
    let capped = limit.clamp(1, 200) as i64;
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, idempotency_key, profile_id, tool_name, arguments_json, result_json,
                    ok, latency_ms, created_at
             FROM mcp_audit_logs
             ORDER BY created_at DESC, rowid DESC
             LIMIT ?1",
        )?;
        let rows = stmt.query_map([capped], row_to_mcp_audit)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    })
}

// =============================================================================
// Row mappers
// =============================================================================

fn row_to_thread(row: &rusqlite::Row<'_>) -> rusqlite::Result<AssistantThread> {
    let ctx_str: String = row.get(3)?;
    let context = serde_json::from_str(&ctx_str).unwrap_or_else(|_| serde_json::json!({}));
    Ok(AssistantThread {
        id: row.get(0)?,
        profile_id: row.get(1)?,
        title: row.get(2)?,
        context,
        created_at: row.get(4)?,
        updated_at: row.get(5)?,
    })
}

fn row_to_message(row: &rusqlite::Row<'_>) -> rusqlite::Result<AssistantMessage> {
    let vb_str: String = row.get(4)?;
    let tc_str: String = row.get(5)?;
    Ok(AssistantMessage {
        id: row.get(0)?,
        thread_id: row.get(1)?,
        role: row.get(2)?,
        content: row.get(3)?,
        visual_blocks: serde_json::from_str(&vb_str).unwrap_or_default(),
        tool_calls: serde_json::from_str(&tc_str).unwrap_or_default(),
        model: row.get(6)?,
        latency_ms: row.get(7)?,
        created_at: row.get(8)?,
    })
}

fn row_to_proposal(row: &rusqlite::Row<'_>) -> rusqlite::Result<AssistantProposal> {
    let payload_str: String = row.get(7)?;
    let payload = serde_json::from_str(&payload_str).unwrap_or_else(|_| serde_json::json!({}));
    Ok(AssistantProposal {
        id: row.get(0)?,
        thread_id: row.get(1)?,
        message_id: row.get(2)?,
        profile_id: row.get(3)?,
        proposal_type: row.get(4)?,
        title: row.get(5)?,
        summary: row.get(6)?,
        payload,
        status: row.get(8)?,
        resolved_at: row.get(9)?,
        created_at: row.get(10)?,
    })
}

fn row_to_mcp_audit(row: &rusqlite::Row<'_>) -> rusqlite::Result<McpAuditReceipt> {
    let args_str: String = row.get(4)?;
    let res_str: String = row.get(5)?;
    Ok(McpAuditReceipt {
        id: row.get(0)?,
        idempotency_key: row.get(1)?,
        profile_id: row.get(2)?,
        tool_name: row.get(3)?,
        arguments: serde_json::from_str(&args_str).unwrap_or_else(|_| serde_json::json!({})),
        result: serde_json::from_str(&res_str).unwrap_or_else(|_| serde_json::json!({})),
        ok: row.get::<_, i64>(6)? != 0,
        latency_ms: row.get(7)?,
        created_at: row.get(8)?,
    })
}
