//! OpenAPI 3.1.0 specification generator matching all `wb-server` HTTP routes.

use serde_json::{json, Value};

/// Generates the authoritative OpenAPI 3.1.0 JSON document for WordBridge Coach v2.
pub fn build_openapi_spec() -> Value {
    json!({
        "openapi": "3.1.0",
        "info": {
            "title": "WordBridge Coach v2 Local API",
            "version": env!("CARGO_PKG_VERSION"),
            "description": "Local-first English learning API (FSRS-6, i+1 readings, offline TTS/ASR, Adro Diamond AI Coach, and MCP JSON-RPC 2.0)."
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
                    "summary": "Grade answer and atomically update FSRS-6 state and telemetry",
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
    })
}
