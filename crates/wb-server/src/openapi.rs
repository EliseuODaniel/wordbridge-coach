//! OpenAPI 3.1.0 specification generator matching all `wb-server` HTTP routes.

use serde_json::{json, Value};

/// Generates the authoritative OpenAPI 3.1.0 JSON document for WordBridge Coach v2.
pub fn build_openapi_spec() -> Value {
    let mut spec = json!({
        "openapi": "3.1.0",
        "info": {
            "title": "WordBridge Coach v2.1 Local API",
            "version": env!("CARGO_PKG_VERSION"),
            "description": "Local-first English learning API (FSRS-6, IRT Placement, Nation's Four Strands, PT-BR Contrastive Clinic, i+1 readings, offline TTS/ASR, Adro Diamond AI Coach, and 14-tool MCP JSON-RPC 2.0)."
        },
        "servers": [
            { "url": "http://127.0.0.1:3007", "description": "Local loopback server" }
        ],
        "paths": {
            "/health": {
                "get": {
                    "operationId": "health",
                    "summary": "Health probe",
                    "responses": { "200": { "description": "Healthy server status" } }
                }
            },
            "/api/v1/runtime/metrics": {
                "get": {
                    "operationId": "runtimeMetrics",
                    "summary": "In-memory route metrics (zero PII) and database/cache counts",
                    "responses": { "200": { "description": "Runtime metrics payload" } }
                }
            },
            "/api/v1/today": {
                "get": {
                    "operationId": "getToday",
                    "summary": "Today learner dashboard summary",
                    "parameters": [{ "name": "profile_id", "in": "query", "schema": { "type": "string" } }],
                    "responses": { "200": { "description": "Today summary" } }
                }
            },
            "/api/v1/progress": {
                "get": {
                    "operationId": "getProgress",
                    "summary": "Longitudinal progress, 18 competencies, curriculum coverage, and FSRS calibration",
                    "parameters": [
                        { "name": "profile_id", "in": "query", "schema": { "type": "string" } },
                        { "name": "days", "in": "query", "schema": { "type": "integer", "default": 30 } }
                    ],
                    "responses": { "200": { "description": "Progress report" } }
                }
            },
            "/api/v1/missions": {
                "get": {
                    "operationId": "listMissions",
                    "summary": "Communicative missions with per-profile progress",
                    "parameters": [
                        { "name": "profile_id", "in": "query", "schema": { "type": "string" } },
                        { "name": "cefr_level", "in": "query", "schema": { "type": "string" } },
                        { "name": "domain", "in": "query", "schema": { "type": "string" } }
                    ],
                    "responses": { "200": { "description": "Missions list" } }
                }
            },
            "/api/v1/profiles": {
                "get": {
                    "operationId": "listProfiles",
                    "summary": "List local learner profiles",
                    "responses": { "200": { "description": "Profiles list" } }
                },
                "post": {
                    "operationId": "createProfile",
                    "summary": "Create a local learner profile",
                    "responses": { "201": { "description": "Created profile" } }
                }
            },
            "/api/v1/profiles/{id}": {
                "patch": {
                    "operationId": "updateProfile",
                    "summary": "Update mutable profile settings",
                    "parameters": [{ "name": "id", "in": "path", "required": true, "schema": { "type": "string" } }],
                    "responses": { "200": { "description": "Updated profile" } }
                },
                "delete": {
                    "operationId": "deleteProfile",
                    "summary": "Delete a learner profile",
                    "parameters": [{ "name": "id", "in": "path", "required": true, "schema": { "type": "string" } }],
                    "responses": { "200": { "description": "Deletion receipt" } }
                }
            },
            "/api/v1/profiles/{id}/export": {
                "get": {
                    "operationId": "exportProfile",
                    "summary": "Portable wordbridge-export-v2 JSON export (Cache-Control: no-store)",
                    "parameters": [{ "name": "id", "in": "path", "required": true, "schema": { "type": "string" } }],
                    "responses": { "200": { "description": "Portable profile JSON export" } }
                }
            },
            "/api/v1/profiles/{id}/backup": {
                "post": {
                    "operationId": "backupProfileDb",
                    "summary": "Verified online SQLite VACUUM INTO backup",
                    "parameters": [{ "name": "id", "in": "path", "required": true, "schema": { "type": "string" } }],
                    "responses": { "201": { "description": "Backup receipt" } }
                }
            },
            "/api/v1/study/next": {
                "get": {
                    "operationId": "studyNext",
                    "summary": "Fetch next FSRS-6 study queue items",
                    "parameters": [
                        { "name": "profile_id", "in": "query", "schema": { "type": "string" } },
                        { "name": "mode", "in": "query", "schema": { "type": "string" } },
                        { "name": "mission_id", "in": "query", "schema": { "type": "string" } },
                        { "name": "custom_session_id", "in": "query", "schema": { "type": "string" } },
                        { "name": "last_sentence_id", "in": "query", "schema": { "type": "string" } },
                        { "name": "limit", "in": "query", "schema": { "type": "integer", "default": 1 } }
                    ],
                    "responses": { "200": { "description": "Study queue response" } }
                }
            },
            "/api/v1/study/answer": {
                "post": {
                    "operationId": "studyAnswer",
                    "summary": "Grade answer with constraints, progressive hints, L1 interference detection, and atomic FSRS-6 update",
                    "responses": { "200": { "description": "Graded FSRS result" } }
                }
            },
            "/api/v1/readings": {
                "get": {
                    "operationId": "listReadings",
                    "summary": "List starter and imported readings with i+1 ratios",
                    "parameters": [
                        { "name": "profile_id", "in": "query", "schema": { "type": "string" } },
                        { "name": "cefr", "in": "query", "schema": { "type": "string" } },
                        { "name": "domain", "in": "query", "schema": { "type": "string" } }
                    ],
                    "responses": { "200": { "description": "Readings list" } }
                },
                "post": {
                    "operationId": "createReading",
                    "summary": "Import a custom English reading passage",
                    "responses": { "201": { "description": "Created reading" } }
                }
            },
            "/api/v1/readings/{id}/analyze": {
                "get": {
                    "operationId": "analyzeReading",
                    "summary": "Analyze reading passage for i+1 known/learning/unknown coverage",
                    "parameters": [
                        { "name": "id", "in": "path", "required": true, "schema": { "type": "string" } },
                        { "name": "profile_id", "in": "query", "schema": { "type": "string" } }
                    ],
                    "responses": { "200": { "description": "Reading i+1 analysis" } }
                }
            },
            "/api/v1/readings/{id}/mine": {
                "post": {
                    "operationId": "mineSentence",
                    "summary": "Atomically mine a sentence into a new FSRS cloze card",
                    "parameters": [{ "name": "id", "in": "path", "required": true, "schema": { "type": "string" } }],
                    "responses": { "201": { "description": "Mined sentence receipt" } }
                }
            },
            "/api/v1/speech/capabilities": {
                "get": {
                    "operationId": "speechCapabilities",
                    "summary": "Honest offline TTS and ASR capability report",
                    "responses": { "200": { "description": "Speech capabilities" } }
                }
            },
            "/api/v1/speech/tts": {
                "get": {
                    "operationId": "speechTts",
                    "summary": "Synthesize cached offline PCM WAV speech",
                    "parameters": [
                        { "name": "text", "in": "query", "required": true, "schema": { "type": "string" } },
                        { "name": "voice", "in": "query", "schema": { "type": "string" } },
                        { "name": "rate", "in": "query", "schema": { "type": "number", "default": 1.0 } }
                    ],
                    "responses": {
                        "200": { "description": "audio/wav stream with X-TTS-Engine and X-Cache headers" },
                        "503": { "description": "TTS_UNAVAILABLE (fallback to browser Web Speech API)" }
                    }
                }
            },
            "/api/v1/speech/assess": {
                "post": {
                    "operationId": "speechAssess",
                    "summary": "Zero-retention ASR assessment, word alignment clarity, and TextPA evidence",
                    "responses": { "200": { "description": "Speech assessment result" } }
                }
            },
            "/api/v1/assistant/capabilities": {
                "get": {
                    "operationId": "assistantCapabilities",
                    "summary": "Adro Diamond AI Gateway capabilities",
                    "responses": { "200": { "description": "Assistant capabilities" } }
                }
            },
            "/api/v1/assistant/threads": {
                "get": {
                    "operationId": "listAssistantThreads",
                    "summary": "List AI coach threads for profile",
                    "parameters": [{ "name": "profile_id", "in": "query", "schema": { "type": "string" } }],
                    "responses": { "200": { "description": "Threads list" } }
                },
                "post": {
                    "operationId": "createAssistantThread",
                    "summary": "Create a new AI coach thread",
                    "responses": { "201": { "description": "Created thread" } }
                }
            },
            "/api/v1/assistant/threads/{id}": {
                "get": {
                    "operationId": "getAssistantThread",
                    "summary": "Get thread detail with messages, wb-visual blocks, and proposals",
                    "parameters": [{ "name": "id", "in": "path", "required": true, "schema": { "type": "string" } }],
                    "responses": { "200": { "description": "Thread detail" } }
                },
                "delete": {
                    "operationId": "deleteAssistantThread",
                    "summary": "Delete an AI coach thread",
                    "parameters": [{ "name": "id", "in": "path", "required": true, "schema": { "type": "string" } }],
                    "responses": { "200": { "description": "Deletion receipt" } }
                }
            },
            "/api/v1/assistant/threads/{id}/turn": {
                "post": {
                    "operationId": "assistantTurn",
                    "summary": "Execute an AI coach turn with Socratic and wb-visual validation",
                    "parameters": [{ "name": "id", "in": "path", "required": true, "schema": { "type": "string" } }],
                    "responses": { "200": { "description": "Turn messages and proposals" } }
                }
            },
            "/api/v1/assistant/proposals/{id}/approve": {
                "post": {
                    "operationId": "approveProposal",
                    "summary": "Approve and apply a pending AI coach proposal",
                    "parameters": [{ "name": "id", "in": "path", "required": true, "schema": { "type": "string" } }],
                    "responses": { "200": { "description": "Approval receipt" } }
                }
            },
            "/api/v1/assistant/proposals/{id}/reject": {
                "post": {
                    "operationId": "rejectProposal",
                    "summary": "Reject a pending AI coach proposal",
                    "parameters": [{ "name": "id", "in": "path", "required": true, "schema": { "type": "string" } }],
                    "responses": { "200": { "description": "Rejection receipt" } }
                }
            },
            "/mcp": {
                "post": {
                    "operationId": "mcpStreamableHttp",
                    "summary": "Loopback-only MCP JSON-RPC 2.0 endpoint",
                    "responses": { "200": { "description": "JSON-RPC 2.0 response" } }
                }
            }
        }
    });

    if let Some(paths) = spec.get_mut("paths").and_then(Value::as_object_mut) {
        paths.insert(
            "/api/v1/placement/start".to_string(),
            json!({
                "post": {
                    "operationId": "startPlacement",
                    "summary": "Start an adaptive 2PL IRT diagnostic placement session",
                    "responses": { "200": { "description": "Initial placement probe and IRT state" } }
                }
            }),
        );
        paths.insert(
            "/api/v1/placement/answer".to_string(),
            json!({
                "post": {
                    "operationId": "answerPlacement",
                    "summary": "Grade a placement probe, update IRT theta/se, and seed FSRS frontier on completion",
                    "responses": { "200": { "description": "Next probe or final placement summary" } }
                }
            }),
        );
        paths.insert(
            "/api/v1/strands/balance".to_string(),
            json!({
                "get": {
                    "operationId": "getStrandsBalance",
                    "summary": "Paul Nation's Four Strands 25/25/25/25 balance over a rolling day window",
                    "parameters": [
                        { "name": "profile_id", "in": "query", "schema": { "type": "string" } },
                        { "name": "days", "in": "query", "schema": { "type": "integer", "default": 7 } }
                    ],
                    "responses": { "200": { "description": "Four Strands balance report" } }
                }
            }),
        );
        paths.insert(
            "/api/v1/study/contrastive-drills".to_string(),
            json!({
                "get": {
                    "operationId": "getContrastiveDrills",
                    "summary": "List curated PT-BR -> EN contrastive L1 interference drills",
                    "parameters": [
                        { "name": "profile_id", "in": "query", "schema": { "type": "string" } },
                        { "name": "limit", "in": "query", "schema": { "type": "integer", "default": 12 } }
                    ],
                    "responses": { "200": { "description": "Contrastive drills list" } }
                }
            }),
        );
        paths.insert(
            "/api/v1/study/fluency-sprint".to_string(),
            json!({
                "get": {
                    "operationId": "getFluencySprint",
                    "summary": "Fetch familiar high-stability items for 60s automaticity sprint",
                    "parameters": [
                        { "name": "profile_id", "in": "query", "schema": { "type": "string" } },
                        { "name": "limit", "in": "query", "schema": { "type": "integer", "default": 20 } }
                    ],
                    "responses": { "200": { "description": "Fluency sprint queue" } }
                }
            }),
        );
        paths.insert(
            "/api/v1/study/harvest-error".to_string(),
            json!({
                "post": {
                    "operationId": "harvestErrorCard",
                    "summary": "Harvest a Roleplay or L1 contrastive error into a due-now FSRS-6 card",
                    "responses": { "201": { "description": "Harvested FSRS card receipt" } }
                }
            }),
        );
        paths.insert(
            "/api/v1/readings/generate-i-plus-1".to_string(),
            json!({
                "post": {
                    "operationId": "generateIPlus1Story",
                    "summary": "Generate and save a personalized ~120-word i+1 story weaving 5-8 due/weak FSRS lemmas",
                    "responses": { "201": { "description": "Generated reading with woven lemmas, coverage, and chunks" } }
                }
            }),
        );
        paths.insert(
            "/api/v1/speech/shadowing-queue".to_string(),
            json!({
                "get": {
                    "operationId": "getShadowingQueue",
                    "summary": "Dynamic personalized shadowing queue with connected-speech annotations",
                    "parameters": [
                        { "name": "profile_id", "in": "query", "schema": { "type": "string" } },
                        { "name": "limit", "in": "query", "schema": { "type": "integer", "default": 8 } }
                    ],
                    "responses": { "200": { "description": "Shadowing queue items" } }
                }
            }),
        );
        paths.insert(
            "/api/v1/speech/fluency-432".to_string(),
            json!({
                "post": {
                    "operationId": "recordFluency432",
                    "summary": "Persist a 4-3-2 speaking fluency run and log Nation's fluency strand activity",
                    "responses": { "201": { "description": "Fluency 4-3-2 delta summary" } }
                }
            }),
        );
    }

    spec
}
