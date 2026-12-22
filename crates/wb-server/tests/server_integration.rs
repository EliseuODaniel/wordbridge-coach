//! End-to-end integration tests for `wb-server` (Axum router, MCP JSON-RPC 2.0,
//! Adro Diamond AI Gateway, offline Speech TTS/ASR, and fail-closed security checks).

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;
use wb_speech::{AsrEngine, TtsEngine};
use wb_storage::{seed_from_dir, Database};

use wb_server::ai_gateway::{
    build_codex_args, extract_and_validate_visual_blocks, parse_agy_json, AiGateway,
    AiGatewayConfig,
};
use wb_server::http::{build_router, is_allowed_loopback_origin};
use wb_server::metrics::MetricsRegistry;
use wb_server::openapi::build_openapi_spec;
use wb_server::state::AppState;
use wb_server::validate_bind_security;

fn repo_data_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("data")
}

struct TestFixture {
    app: axum::Router,
    temp_root: PathBuf,
}

impl Drop for TestFixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.temp_root);
    }
}

fn setup_fixture(label: &str, auth_token: Option<String>) -> TestFixture {
    let temp_root = std::env::temp_dir().join(format!(
        "wb-server-test-{label}-{}",
        uuid::Uuid::new_v4()
    ));
    std::fs::create_dir_all(&temp_root).expect("create temp_root");
    let db_path = temp_root.join("wordbridge.db");
    let backups_dir = temp_root.join("backups");
    let tts_cache_dir = temp_root.join("tts_cache");
    let bin_dir = temp_root.join("bin");
    let models_dir = temp_root.join("models");
    let sessions_file = temp_root.join("agy-sessions.json");

    let db = Database::open(&db_path).expect("open db");
    let data_dir = repo_data_dir();
    seed_from_dir(&db, &data_dir).expect("seed db");

    let tts = TtsEngine::with_paths(&tts_cache_dir, &bin_dir, &models_dir).expect("init tts");
    let asr = AsrEngine::with_explicit(None, None);
    let ai = Arc::new(AiGateway::new(AiGatewayConfig::mock_only(sessions_file)));

    let state = AppState {
        db,
        tts,
        asr,
        ai,
        metrics: Arc::new(MetricsRegistry::new()),
        started_at: Instant::now(),
        auth_token,
        backups_dir,
        data_dir,
    };

    TestFixture {
        app: build_router(state),
        temp_root,
    }
}

async fn send_json(
    app: &axum::Router,
    method: Method,
    uri: &str,
    body: Option<Value>,
) -> (StatusCode, axum::http::HeaderMap, Value) {
    let mut builder = Request::builder().method(method).uri(uri);
    let req_body = if let Some(val) = body {
        builder = builder.header(header::CONTENT_TYPE, "application/json");
        Body::from(serde_json::to_vec(&val).expect("serialize body"))
    } else {
        Body::empty()
    };
    let req = builder.body(req_body).expect("build request");
    let resp = app.clone().oneshot(req).await.expect("oneshot");
    let status = resp.status();
    let headers = resp.headers().clone();
    let bytes = resp
        .into_body()
        .collect()
        .await
        .expect("collect body")
        .to_bytes();
    let parsed: Value = serde_json::from_slice(&bytes).unwrap_or_else(|_| {
        json!({ "_raw": String::from_utf8_lossy(&bytes).to_string() })
    });
    (status, headers, parsed)
}

#[tokio::test]
async fn health_today_progress_missions_and_metrics_end_to_end() {
    let fx = setup_fixture("core-reads", None);

    let (status, _, health) = send_json(&fx.app, Method::GET, "/health", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(health["status"], "ok");
    assert_eq!(health["db_ready"], true);
    assert_eq!(health["lexicon_count"], 524);

    let (status, _, today) = send_json(&fx.app, Method::GET, "/api/v1/today", None).await;
    assert_eq!(status, StatusCode::OK);
    assert!(today["profile_id"].as_str().is_some());
    assert!(today["new_available"].as_i64().unwrap_or(0) > 0);

    let (status, _, missions) = send_json(&fx.app, Method::GET, "/api/v1/missions", None).await;
    assert_eq!(status, StatusCode::OK);
    let mlist = missions["missions"].as_array().expect("missions array");
    assert_eq!(mlist.len(), 8);
    assert!(mlist[0]["progress"]["status"].is_string());

    let (status, _, progress) =
        send_json(&fx.app, Method::GET, "/api/v1/progress?days=30", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(progress["days"], 30);
    assert_eq!(progress["competencies"].as_array().map(|a| a.len()), Some(18));

    let (status, _, metrics) =
        send_json(&fx.app, Method::GET, "/api/v1/runtime/metrics", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(metrics["lexicon_entries"], 524);
    assert!(metrics["routes"].as_array().is_some_and(|r| !r.is_empty()));
}

#[tokio::test]
async fn profiles_crud_export_no_store_and_verified_backup() {
    let fx = setup_fixture("profiles", None);

    // Create second profile
    let (status, _, created) = send_json(
        &fx.app,
        Method::POST,
        "/api/v1/profiles",
        Some(json!({
            "name": "Marina",
            "cefr_target": "B2",
            "daily_new_limit": 20
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let pid = created["id"].as_str().expect("profile id").to_string();
    assert_eq!(created["name"], "Marina");

    // Patch profile
    let (status, _, updated) = send_json(
        &fx.app,
        Method::PATCH,
        &format!("/api/v1/profiles/{pid}"),
        Some(json!({ "daily_new_limit": 25, "theme": "obsidian" })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(updated["daily_new_limit"], 25);
    assert_eq!(updated["theme"], "obsidian");

    // Export JSON with Cache-Control: no-store
    let (status, headers, exported) = send_json(
        &fx.app,
        Method::GET,
        &format!("/api/v1/profiles/{pid}/export"),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        headers
            .get(header::CACHE_CONTROL)
            .and_then(|h| h.to_str().ok()),
        Some("no-store")
    );
    assert_eq!(exported["schema_version"], "wordbridge-export-v2");
    assert_eq!(exported["profile"]["id"], pid);

    // Verified VACUUM INTO backup
    let (status, _, backup) = send_json(
        &fx.app,
        Method::POST,
        &format!("/api/v1/profiles/{pid}/backup"),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(backup["integrity_ok"], true);
    assert!(backup["size_bytes"].as_u64().unwrap_or(0) > 0);

    // Delete created profile
    let (status, _, deleted) = send_json(
        &fx.app,
        Method::DELETE,
        &format!("/api/v1/profiles/{pid}"),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(deleted["deleted"], true);
}

#[tokio::test]
async fn study_loop_and_readings_analyze_mine_end_to_end() {
    let fx = setup_fixture("study-readings", None);

    // Study next + answer
    let (status, _, queue) =
        send_json(&fx.app, Method::GET, "/api/v1/study/next?limit=2", None).await;
    assert_eq!(status, StatusCode::OK);
    let items = queue["items"].as_array().expect("study items");
    assert_eq!(items.len(), 2);
    let card_id = items[0]["card_id"].as_str().expect("card_id");
    let target = items[0]["cloze_target"].as_str().expect("cloze_target");

    let (status, _, answered) = send_json(
        &fx.app,
        Method::POST,
        "/api/v1/study/answer",
        Some(json!({
            "card_id": card_id,
            "mode": "cloze",
            "response_text": target,
            "rating": 3,
            "latency_ms": 1200
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(answered["accepted"], true);
    assert_eq!(answered["applied_rating"], 3);

    // Readings list + analyze + mine
    let (status, _, readings) = send_json(&fx.app, Method::GET, "/api/v1/readings", None).await;
    assert_eq!(status, StatusCode::OK);
    let rlist = readings["readings"].as_array().expect("readings");
    assert_eq!(rlist.len(), 6);
    let first_id = rlist[0]["id"].as_str().expect("reading id");

    let (status, _, analyzed) = send_json(
        &fx.app,
        Method::GET,
        &format!("/api/v1/readings/{first_id}/analyze"),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(analyzed["tokens"].as_array().is_some_and(|t| !t.is_empty()));
    assert!(analyzed["sentences"]
        .as_array()
        .is_some_and(|s| !s.is_empty()));

    let (status, _, mined) = send_json(
        &fx.app,
        Method::POST,
        &format!("/api/v1/readings/{first_id}/mine"),
        Some(json!({
            "sentence_text": "Every weekday, Lucas wakes up early to study English.",
            "target_lemma": "weekday",
            "pt_br_gloss": "dia de semana",
            "translation_pt": "Todo dia de semana, Lucas acorda cedo para estudar inglês."
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(mined["target_lemma"], "weekday");
    assert!(mined["card_id"].as_str().is_some());
}

#[tokio::test]
async fn speech_capabilities_tts_cache_miss_hit_and_assess_textpa() {
    let fx = setup_fixture("speech", None);

    let (status, _, caps) =
        send_json(&fx.app, Method::GET, "/api/v1/speech/capabilities", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(caps["asr"]["phoneme_scoring"], false);
    assert_eq!(caps["asr"]["stored"], false);

    // TTS MISS then HIT (on Windows SAPI is available offline)
    if caps["tts"]["available"] == true {
        let req1 = Request::builder()
            .method(Method::GET)
            .uri("/api/v1/speech/tts?text=Good%20morning&rate=1.0")
            .body(Body::empty())
            .expect("req1");
        let resp1 = fx.app.clone().oneshot(req1).await.expect("resp1");
        assert_eq!(resp1.status(), StatusCode::OK);
        assert_eq!(
            resp1.headers().get("X-Cache").and_then(|v| v.to_str().ok()),
            Some("MISS")
        );
        let bytes1 = resp1.into_body().collect().await.expect("b1").to_bytes();
        assert!(bytes1.len() > 44);
        assert_eq!(&bytes1[0..4], b"RIFF");
        assert_eq!(&bytes1[8..12], b"WAVE");

        let req2 = Request::builder()
            .method(Method::GET)
            .uri("/api/v1/speech/tts?text=Good%20morning&rate=1.0")
            .body(Body::empty())
            .expect("req2");
        let resp2 = fx.app.clone().oneshot(req2).await.expect("resp2");
        assert_eq!(resp2.status(), StatusCode::OK);
        assert_eq!(
            resp2.headers().get("X-Cache").and_then(|v| v.to_str().ok()),
            Some("HIT")
        );
    }

    // Speech assess via transcript_override -> TextPA evidence + recognition_clarity
    let (status, _, assessed) = send_json(
        &fx.app,
        Method::POST,
        "/api/v1/speech/assess",
        Some(json!({
            "reference_text": "Let's check the schedule before booking the call.",
            "transcript_override": "lets check the schedule before booking the call"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(assessed["stored"], false);
    assert_eq!(assessed["phoneme_scoring"], false);
    assert!(assessed["recognition_clarity"].as_f64().unwrap_or(0.0) >= 0.85);
    assert_eq!(assessed["textpa_evidence"]["pattern"], "TextPA");
}

#[tokio::test]
async fn assistant_threads_turn_socratic_and_proposal_approval() {
    let fx = setup_fixture("assistant", None);

    let (status, _, caps) =
        send_json(&fx.app, Method::GET, "/api/v1/assistant/capabilities", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(caps["available"], true);
    assert_eq!(caps["provider"], "mock");

    // Create thread
    let (status, _, created) = send_json(
        &fx.app,
        Method::POST,
        "/api/v1/assistant/threads",
        Some(json!({
            "title": "Standup Prep",
            "context": { "screen": "today" }
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let tid = created["thread"]["id"]
        .as_str()
        .expect("thread id")
        .to_string();

    // Run turn asking for a custom mission -> generates visual block + pending proposal
    let (status, _, turn) = send_json(
        &fx.app,
        Method::POST,
        &format!("/api/v1/assistant/threads/{tid}/turn"),
        Some(json!({
            "content": "Create a short mission for daily standup blockers.",
            "mode": "coach"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(turn["socratic_valid"], true);
    assert_eq!(
        turn["assistant_message"]["visual_blocks"]
            .as_array()
            .map(|a| a.len()),
        Some(1)
    );
    let proposals = turn["proposals"].as_array().expect("proposals");
    assert_eq!(proposals.len(), 1);
    let prop_id = proposals[0]["id"].as_str().expect("proposal id");

    // Approve proposal -> creates custom mission
    let (status, _, approved) = send_json(
        &fx.app,
        Method::POST,
        &format!("/api/v1/assistant/proposals/{prop_id}/approve"),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(approved["status"], "approved");
    assert_eq!(approved["applied_result"]["kind"], "mission");

    // Guided practice try-1 must withhold expected answer
    let (status, _, guided) = send_json(
        &fx.app,
        Method::POST,
        &format!("/api/v1/assistant/threads/{tid}/turn"),
        Some(json!({
            "content": "Give me a hint for this blank",
            "mode": "guided_practice",
            "attempt": 1,
            "expected_answer": "schedule"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(guided["socratic_valid"], true);
    assert!(
        !guided["assistant_message"]["content"]
            .as_str()
            .unwrap_or("")
            .to_ascii_lowercase()
            .contains("schedule")
    );
}

#[tokio::test]
async fn mcp_initialize_tools_list_and_tools_call_with_policy() {
    let fx = setup_fixture("mcp", None);

    // 1. initialize
    let (status, _, init) = send_json(
        &fx.app,
        Method::POST,
        "/mcp",
        Some(json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": { "protocolVersion": "2024-11-05" }
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(init["result"]["serverInfo"]["name"], "wordbridge-coach");

    // 2. tools/list -> all 12 tools
    let (status, _, list) = send_json(
        &fx.app,
        Method::POST,
        "/mcp",
        Some(json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/list"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let tools = list["result"]["tools"].as_array().expect("tools");
    assert_eq!(tools.len(), 12);

    // 3. tools/call -> search_lexicon_fts
    let (status, _, search) = send_json(
        &fx.app,
        Method::POST,
        "/mcp",
        Some(json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {
                "name": "search_lexicon_fts",
                "arguments": { "query": "good", "limit": 5 }
            }
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(search["result"]["isError"], false);
    assert!(search["result"]["structuredContent"]["count"]
        .as_u64()
        .unwrap_or(0)
        >= 1);

    // 4. unknown tool -> fail-closed deny
    let (status, _, denied) = send_json(
        &fx.app,
        Method::POST,
        "/mcp",
        Some(json!({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": {
                "name": "exec_shell",
                "arguments": {}
            }
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(denied["error"]["code"], -32001);
}

#[tokio::test]
async fn security_fail_closed_bind_bearer_auth_cors_and_openapi() {
    // Non-loopback without token MUST fail closed
    assert!(validate_bind_security("0.0.0.0", None).is_err());
    assert!(validate_bind_security("192.168.1.50", Some("   ")).is_err());
    assert!(validate_bind_security("0.0.0.0", Some("secret-tok")).is_ok());
    assert!(validate_bind_security("127.0.0.1", None).is_ok());
    assert!(validate_bind_security("localhost", None).is_ok());
    assert!(validate_bind_security("::1", None).is_ok());

    // Loopback-only CORS origin predicate
    assert!(is_allowed_loopback_origin("http://localhost:5173"));
    assert!(is_allowed_loopback_origin("http://127.0.0.1:3007"));
    assert!(is_allowed_loopback_origin("http://[::1]:3007"));
    assert!(!is_allowed_loopback_origin("https://evil.example"));
    assert!(!is_allowed_loopback_origin("*"));

    // Bearer auth protects /api/v1/* when configured, while /health remains reachable
    let fx = setup_fixture("auth", Some("top-secret-token".to_string()));
    let (health_status, _, _) = send_json(&fx.app, Method::GET, "/health", None).await;
    assert_eq!(health_status, StatusCode::OK);

    let (unauth_status, _, _) = send_json(&fx.app, Method::GET, "/api/v1/today", None).await;
    assert_eq!(unauth_status, StatusCode::UNAUTHORIZED);

    let req = Request::builder()
        .method(Method::GET)
        .uri("/api/v1/today")
        .header(header::AUTHORIZATION, "Bearer top-secret-token")
        .body(Body::empty())
        .expect("authed req");
    let resp = fx.app.clone().oneshot(req).await.expect("authed resp");
    assert_eq!(resp.status(), StatusCode::OK);

    // Gateway unit helpers: agy JSON parser, wb-visual extractor, codex args
    let parsed = parse_agy_json("noise line\n{\"conversation_id\":\"c1\",\"response\":\"hello\"}")
        .expect("parse agy json");
    assert_eq!(parsed["conversation_id"], "c1");

    let blocks = extract_and_validate_visual_blocks(
        "Intro\n```wb-visual\n{\"version\":1,\"kind\":\"metrics\",\"title\":\"Stats\",\"items\":[{\"label\":\"Due\",\"value\":\"5\",\"tone\":\"neutral\"}]}\n```\n```wb-visual\n{\"version\":99,\"kind\":\"metrics\"}\n```",
    );
    assert_eq!(blocks.len(), 1);

    let codex_agent_args = build_codex_args(true, &PathBuf::from("wordbridge.exe"), None);
    assert!(codex_agent_args
        .iter()
        .any(|a| a == "features.shell_tool=false"));
    assert!(codex_agent_args
        .iter()
        .any(|a| a.starts_with("mcp_servers.wordbridge.enabled_tools=")));

    // OpenAPI 3.1 spec covers key endpoints
    let spec = build_openapi_spec();
    assert_eq!(spec["openapi"], "3.1.0");
    let paths = spec["paths"].as_object().expect("paths");
    assert!(paths.contains_key("/health"));
    assert!(paths.contains_key("/api/v1/study/next"));
    assert!(paths.contains_key("/api/v1/assistant/threads/{id}/turn"));
    assert!(paths.contains_key("/mcp"));
}
