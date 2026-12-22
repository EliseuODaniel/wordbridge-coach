# WordBridge Coach v2 — Shared Contracts

> Authoritative schema and interface contract for `wb-core`, `wb-storage`, `wb-speech`, `wb-server`, and the v2 frontend.
> All timestamps are ISO-8601 UTC strings (`YYYY-MM-DDTHH:MM:SSZ`). All primary keys are opaque UTF-8 strings (UUID v4 or deterministic slugs for seeded records).

---

## 1. SQLite Schema (`wb-storage`)

PRAGMAs required on every connection:
- `PRAGMA foreign_keys = ON;`
- `PRAGMA journal_mode = WAL;`
- `PRAGMA synchronous = NORMAL;`
- `PRAGMA busy_timeout = 5000;`

### 1.1 Core Tables (15 Tables)

| # | Table | Primary Key | Foreign Keys | Columns |
|---|---|---|---|---|
| 1 | `profiles` | `id TEXT PRIMARY KEY` | `active_mission_id -> missions(id) ON DELETE SET NULL` | `id`, `name TEXT NOT NULL`, `native_lang TEXT NOT NULL DEFAULT 'pt-BR'`, `target_lang TEXT NOT NULL DEFAULT 'en'`, `cefr_target TEXT NOT NULL DEFAULT 'B1'`, `daily_new_limit INTEGER NOT NULL DEFAULT 15`, `daily_review_limit INTEGER NOT NULL DEFAULT 100`, `desired_retention REAL NOT NULL DEFAULT 0.90`, `active_mission_id TEXT`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL` |
| 2 | `lexicon_entries` | `id TEXT PRIMARY KEY` | — | `id`, `lemma TEXT NOT NULL`, `display_text TEXT NOT NULL`, `pos TEXT NOT NULL`, `cefr_level TEXT NOT NULL`, `frequency_rank INTEGER`, `ngsl_band INTEGER`, `ipa TEXT`, `pt_br_gloss TEXT NOT NULL`, `definition_en TEXT NOT NULL`, `domain TEXT NOT NULL`, `example_en TEXT NOT NULL`, `example_pt TEXT NOT NULL`, `source TEXT NOT NULL DEFAULT 'everyday_en_v3'`, `created_at TEXT NOT NULL` |
| 3 | `sentences` | `id TEXT PRIMARY KEY` | `lexicon_entry_id -> lexicon_entries(id) ON DELETE CASCADE`, `reading_id -> readings(id) ON DELETE SET NULL` | `id`, `lexicon_entry_id TEXT NOT NULL`, `reading_id TEXT`, `text_en TEXT NOT NULL`, `text_pt TEXT NOT NULL`, `cloze_target TEXT NOT NULL`, `cefr_level TEXT NOT NULL`, `domain TEXT NOT NULL`, `audio_hash TEXT`, `source TEXT NOT NULL DEFAULT 'curated'`, `created_at TEXT NOT NULL` |
| 4 | `fsrs_cards` | `id TEXT PRIMARY KEY` | `profile_id -> profiles(id) ON DELETE CASCADE`, `lexicon_entry_id -> lexicon_entries(id) ON DELETE CASCADE`, `sentence_id -> sentences(id) ON DELETE SET NULL` | `id`, `profile_id TEXT NOT NULL`, `lexicon_entry_id TEXT NOT NULL`, `sentence_id TEXT`, `card_type TEXT NOT NULL CHECK(card_type IN ('recognition','recall','cloze','listening','speaking'))`, `state TEXT NOT NULL CHECK(state IN ('new','learning','review','relearning'))`, `stability REAL NOT NULL DEFAULT 0.0`, `difficulty REAL NOT NULL DEFAULT 5.0`, `elapsed_days REAL NOT NULL DEFAULT 0.0`, `scheduled_days REAL NOT NULL DEFAULT 0.0`, `reps INTEGER NOT NULL DEFAULT 0`, `lapses INTEGER NOT NULL DEFAULT 0`, `last_review_at TEXT`, `due_at TEXT NOT NULL`, `suspended INTEGER NOT NULL DEFAULT 0`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL` |
| 5 | `review_logs` | `id TEXT PRIMARY KEY` | `profile_id -> profiles(id) ON DELETE CASCADE`, `card_id -> fsrs_cards(id) ON DELETE CASCADE` | `id`, `profile_id TEXT NOT NULL`, `card_id TEXT NOT NULL`, `rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 4)`, `mode TEXT NOT NULL`, `response_text TEXT`, `expected_text TEXT`, `score REAL NOT NULL`, `latency_ms INTEGER NOT NULL DEFAULT 0`, `stability_before REAL NOT NULL`, `stability_after REAL NOT NULL`, `difficulty_before REAL NOT NULL`, `difficulty_after REAL NOT NULL`, `scheduled_days REAL NOT NULL`, `reviewed_at TEXT NOT NULL` |
| 6 | `readings` | `id TEXT PRIMARY KEY` | `profile_id -> profiles(id) ON DELETE CASCADE` (nullable for global starter readings) | `id`, `profile_id TEXT`, `title TEXT NOT NULL`, `cefr_level TEXT NOT NULL`, `domain TEXT NOT NULL`, `body TEXT NOT NULL`, `glossary_json TEXT NOT NULL DEFAULT '{}'`, `word_count INTEGER NOT NULL`, `source TEXT NOT NULL DEFAULT 'starter'`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL` |
| 7 | `reading_mined_cards` | `id TEXT PRIMARY KEY` | `reading_id -> readings(id) ON DELETE CASCADE`, `profile_id -> profiles(id) ON DELETE CASCADE`, `sentence_id -> sentences(id) ON DELETE CASCADE`, `card_id -> fsrs_cards(id) ON DELETE CASCADE` | `id`, `reading_id TEXT NOT NULL`, `profile_id TEXT NOT NULL`, `sentence_id TEXT NOT NULL`, `card_id TEXT NOT NULL`, `target_lemma TEXT NOT NULL`, `mined_at TEXT NOT NULL` |
| 8 | `missions` | `id TEXT PRIMARY KEY` | `profile_id -> profiles(id) ON DELETE CASCADE` (nullable for built-in catalog) | `id`, `slug TEXT NOT NULL UNIQUE`, `title TEXT NOT NULL`, `description TEXT NOT NULL`, `cefr_level TEXT NOT NULL`, `domain TEXT NOT NULL`, `goal_json TEXT NOT NULL`, `target_lemmas_json TEXT NOT NULL`, `is_custom INTEGER NOT NULL DEFAULT 0`, `profile_id TEXT`, `created_at TEXT NOT NULL` |
| 9 | `mission_progress` | `id TEXT PRIMARY KEY` | `profile_id -> profiles(id) ON DELETE CASCADE`, `mission_id -> missions(id) ON DELETE CASCADE` | `id`, `profile_id TEXT NOT NULL`, `mission_id TEXT NOT NULL`, `status TEXT NOT NULL CHECK(status IN ('not_started','in_progress','completed'))`, `completed_steps INTEGER NOT NULL DEFAULT 0`, `total_steps INTEGER NOT NULL DEFAULT 1`, `mastery_score REAL NOT NULL DEFAULT 0.0`, `started_at TEXT`, `completed_at TEXT`, `updated_at TEXT NOT NULL`, `UNIQUE(profile_id, mission_id)` |
| 10 | `skill_edges` | `id TEXT PRIMARY KEY` | `profile_id -> profiles(id) ON DELETE CASCADE` | `id`, `profile_id TEXT NOT NULL`, `skill_key TEXT NOT NULL`, `category TEXT NOT NULL CHECK(category IN ('lexicon','grammar','domain','speech'))`, `mastery_score REAL NOT NULL DEFAULT 0.0`, `exposure_count INTEGER NOT NULL DEFAULT 0`, `error_count INTEGER NOT NULL DEFAULT 0`, `last_practiced_at TEXT`, `updated_at TEXT NOT NULL`, `UNIQUE(profile_id, skill_key, category)` |
| 11 | `speech_assessments` | `id TEXT PRIMARY KEY` | `profile_id -> profiles(id) ON DELETE CASCADE`, `card_id -> fsrs_cards(id) ON DELETE SET NULL` | `id`, `profile_id TEXT NOT NULL`, `card_id TEXT`, `reference_text TEXT NOT NULL`, `transcript TEXT NOT NULL`, `wer REAL NOT NULL`, `cer REAL NOT NULL`, `pronunciation_score REAL NOT NULL`, `phoneme_feedback_json TEXT NOT NULL DEFAULT '[]'`, `engine TEXT NOT NULL`, `duration_ms INTEGER NOT NULL DEFAULT 0`, `created_at TEXT NOT NULL` |
| 12 | `assistant_threads` | `id TEXT PRIMARY KEY` | `profile_id -> profiles(id) ON DELETE CASCADE` | `id`, `profile_id TEXT NOT NULL`, `title TEXT NOT NULL`, `context_json TEXT NOT NULL DEFAULT '{}'`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL` |
| 13 | `assistant_messages` | `id TEXT PRIMARY KEY` | `thread_id -> assistant_threads(id) ON DELETE CASCADE` | `id`, `thread_id TEXT NOT NULL`, `role TEXT NOT NULL CHECK(role IN ('user','assistant','tool','system'))`, `content TEXT NOT NULL`, `visual_blocks_json TEXT NOT NULL DEFAULT '[]'`, `tool_calls_json TEXT NOT NULL DEFAULT '[]'`, `model TEXT`, `latency_ms INTEGER NOT NULL DEFAULT 0`, `created_at TEXT NOT NULL` |
| 14 | `assistant_proposals` | `id TEXT PRIMARY KEY` | `thread_id -> assistant_threads(id) ON DELETE CASCADE`, `message_id -> assistant_messages(id) ON DELETE SET NULL`, `profile_id -> profiles(id) ON DELETE CASCADE` | `id`, `thread_id TEXT NOT NULL`, `message_id TEXT`, `profile_id TEXT NOT NULL`, `proposal_type TEXT NOT NULL CHECK(proposal_type IN ('create_mission','mine_card','sentence_variants','custom_session','reading_import'))`, `title TEXT NOT NULL`, `summary TEXT NOT NULL`, `payload_json TEXT NOT NULL`, `status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected'))`, `resolved_at TEXT`, `created_at TEXT NOT NULL` |
| 15 | `calibration_snapshots` | `id TEXT PRIMARY KEY` | `profile_id -> profiles(id) ON DELETE CASCADE` | `id`, `profile_id TEXT NOT NULL`, `sample_size INTEGER NOT NULL`, `target_retention REAL NOT NULL`, `observed_retention REAL NOT NULL`, `rmse_bins REAL NOT NULL`, `log_loss REAL NOT NULL`, `recommended_w_json TEXT NOT NULL DEFAULT '[]'`, `computed_at TEXT NOT NULL` |

Required secondary indexes:
- `idx_fsrs_cards_due ON fsrs_cards(profile_id, suspended, due_at)`
- `idx_review_logs_profile_time ON review_logs(profile_id, reviewed_at DESC)`
- `idx_lexicon_lemma ON lexicon_entries(lemma)`
- `idx_sentences_lexicon ON sentences(lexicon_entry_id)`
- `idx_assistant_messages_thread ON assistant_messages(thread_id, created_at ASC)`
- `idx_assistant_proposals_profile_status ON assistant_proposals(profile_id, status)`

### 1.2 Full-Text Search (`lexicon_fts`)

```sql
CREATE VIRTUAL TABLE IF NOT EXISTS lexicon_fts USING fts5(
    lemma,
    display_text,
    pt_br_gloss,
    definition_en,
    domain,
    example_en,
    content='lexicon_entries',
    content_rowid='rowid',
    tokenize='unicode61 remove_diacritics 2'
);
```

Synchronized via `AFTER INSERT`, `AFTER DELETE`, and `AFTER UPDATE` triggers on `lexicon_entries`.

---

## 2. REST API (`/api/v1/*`)

### 2.1 Common Conventions
- Content-Type: `application/json` (except `GET /api/v1/speech/tts` which returns `audio/wav` or `audio/mpeg`).
- Profile scoping: endpoints that operate on learner state accept `?profile_id=<id>` (or `profile_id` in JSON body). When omitted, the server resolves the active/default profile.
- Standard error envelope (HTTP `4xx` / `5xx`):
```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Profile not found",
    "details": {}
  }
}
```

### 2.2 Health & Runtime

#### `GET /health`
Response `200`:
```json
{
  "status": "ok",
  "version": "2.0.0",
  "sqlite_version": "3.46.1",
  "db_ready": true,
  "lexicon_count": 2800,
  "uptime_seconds": 42
}
```

#### `GET /api/v1/runtime/metrics`
Response `200`:
```json
{
  "uptime_seconds": 42,
  "db_path": "wordbridge.db",
  "db_size_bytes": 1048576,
  "lexicon_entries": 2800,
  "total_profiles": 1,
  "total_reviews": 124,
  "tts_cache_entries": 18,
  "tts_cache_bytes": 524288,
  "memory_rss_bytes": null
}
```

### 2.3 Today Dashboard & Progress

#### `GET /api/v1/today?profile_id=<id>`
Response `200`:
```json
{
  "profile_id": "prof-1",
  "date": "2026-12-22",
  "due_count": 14,
  "new_available": 15,
  "reviewed_today": 8,
  "streak_days": 5,
  "estimated_retention": 0.91,
  "active_mission": {
    "id": "mission-work-standup",
    "slug": "work-standup",
    "title": "Daily Standup Clarity",
    "status": "in_progress",
    "completed_steps": 2,
    "total_steps": 5,
    "mastery_score": 0.64
  },
  "recommended_reading": {
    "id": "starter-a2-work-standup",
    "title": "Quick Morning Standup",
    "cefr_level": "A2",
    "domain": "work_standup",
    "known_ratio": 0.93
  },
  "weak_words": [
    {
      "lexicon_entry_id": "lex-101",
      "lemma": "schedule",
      "pt_br_gloss": "cronograma / agenda",
      "lapses": 3,
      "difficulty": 7.4,
      "retrievability": 0.62
    }
  ]
}
```

#### `GET /api/v1/progress?profile_id=<id>&days=30`
Response `200`:
```json
{
  "profile_id": "prof-1",
  "days": 30,
  "total_reviews": 320,
  "known_lemmas": 412,
  "learning_lemmas": 48,
  "average_retention": 0.905,
  "streak_days": 5,
  "daily_activity": [
    { "date": "2026-12-22", "reviews": 18, "correct": 16, "new_cards": 5 }
  ],
  "cefr_breakdown": [
    { "cefr_level": "A1", "known": 210, "total": 450 },
    { "cefr_level": "A2", "known": 140, "total": 650 }
  ],
  "skill_graph": [
    { "skill_key": "work_standup", "category": "domain", "mastery_score": 0.72, "exposure_count": 24, "error_count": 3 }
  ],
  "calibration": {
    "sample_size": 320,
    "target_retention": 0.90,
    "observed_retention": 0.89,
    "rmse_bins": 0.041,
    "log_loss": 0.312
  }
}
```

### 2.4 Profiles, Export & Backup

#### `GET /api/v1/profiles`
Response `200`: `{ "profiles": [ <Profile> ] }`

#### `POST /api/v1/profiles`
Request:
```json
{
  "name": "Eliseu",
  "native_lang": "pt-BR",
  "target_lang": "en",
  "cefr_target": "B1",
  "daily_new_limit": 15,
  "daily_review_limit": 100,
  "desired_retention": 0.90
}
```
Response `201`: `<Profile>`

#### `PATCH /api/v1/profiles/{id}`
Request (all fields optional):
```json
{
  "name": "Eliseu",
  "cefr_target": "B2",
  "daily_new_limit": 20,
  "daily_review_limit": 120,
  "desired_retention": 0.92,
  "active_mission_id": "mission-work-standup"
}
```
Response `200`: `<Profile>`

#### `DELETE /api/v1/profiles/{id}`
Response `200`: `{ "deleted": true, "id": "prof-1" }`

#### `GET /api/v1/profiles/{id}/export`
Response `200`:
```json
{
  "schema_version": "wordbridge-export-v2",
  "exported_at": "2026-12-22T19:30:00Z",
  "profile": {},
  "fsrs_cards": [],
  "review_logs": [],
  "readings": [],
  "mission_progress": [],
  "skill_edges": []
}
```

#### `POST /api/v1/profiles/{id}/backup`
Response `201`:
```json
{
  "profile_id": "prof-1",
  "backup_path": "backups/wordbridge-prof-1-20261222T193000Z.db",
  "size_bytes": 1048576,
  "created_at": "2026-12-22T19:30:00Z"
}
```

### 2.5 Study Loop (FSRS-6)

#### `GET /api/v1/study/next?profile_id=<id>&mode=<all|review|new|mission>&mission_id=<id>&limit=1`
Response `200`:
```json
{
  "queue_remaining": 14,
  "items": [
    {
      "card_id": "card-1",
      "lexicon_entry_id": "lex-101",
      "sentence_id": "sent-55",
      "card_type": "cloze",
      "state": "review",
      "lemma": "schedule",
      "display_text": "schedule",
      "ipa": "/ˈskedʒuːl/",
      "cefr_level": "A2",
      "domain": "work_standup",
      "pt_br_gloss": "cronograma / agenda",
      "definition_en": "a plan of activities and times",
      "prompt_en": "Let's check the _____ before booking the call.",
      "full_sentence_en": "Let's check the schedule before booking the call.",
      "translation_pt": "Vamos verificar a agenda antes de marcar a chamada.",
      "cloze_target": "schedule",
      "due_at": "2026-12-22T18:00:00Z",
      "stability": 4.2,
      "difficulty": 5.1,
      "reps": 3,
      "lapses": 0,
      "interval_previews": {
        "again_days": 0.01,
        "hard_days": 2.1,
        "good_days": 5.4,
        "easy_days": 9.8
      }
    }
  ]
}
```

#### `POST /api/v1/study/answer`
Request:
```json
{
  "profile_id": "prof-1",
  "card_id": "card-1",
  "mode": "cloze",
  "response_text": "schedule",
  "rating": 3,
  "latency_ms": 2400
}
```
(`rating` is `1`=Again, `2`=Hard, `3`=Good, `4`=Easy; if omitted, server derives suggested rating from graded `response_text`.)
Response `200`:
```json
{
  "card_id": "card-1",
  "review_log_id": "rev-99",
  "accepted": true,
  "score": 1.0,
  "feedback": "Exact match.",
  "expected_text": "schedule",
  "applied_rating": 3,
  "next_state": "review",
  "stability": 8.9,
  "difficulty": 4.95,
  "scheduled_days": 9.0,
  "due_at": "2026-12-31T19:30:00Z"
}
```

### 2.6 Readings (`i+1` Comprehensible Input & Sentence Mining)

#### `GET /api/v1/readings?profile_id=<id>&cefr=<A1|A2|B1>&domain=<slug>`
Response `200`:
```json
{
  "readings": [
    {
      "id": "starter-a1-daily-routine",
      "title": "A Calm Morning Routine",
      "cefr_level": "A1",
      "domain": "daily_routine",
      "word_count": 103,
      "source": "starter",
      "known_ratio": 0.94,
      "unknown_count": 4,
      "created_at": "2026-12-22T19:00:00Z"
    }
  ]
}
```

#### `POST /api/v1/readings`
Request:
```json
{
  "profile_id": "prof-1",
  "title": "Standup Notes",
  "cefr_level": "A2",
  "domain": "work_standup",
  "body": "Yesterday we shipped the search patch...",
  "glossary": { "shipped": "lançamos / entregamos" }
}
```
Response `201`: `{ "reading": { ... } }`

#### `GET /api/v1/readings/{id}/analyze?profile_id=<id>`
Response `200`:
```json
{
  "reading": {
    "id": "starter-a1-daily-routine",
    "title": "A Calm Morning Routine",
    "cefr_level": "A1",
    "domain": "daily_routine",
    "body": "...",
    "glossary": { "weekday": "dia de semana" },
    "word_count": 103
  },
  "known_ratio": 0.94,
  "i_plus_one_score": 0.96,
  "tokens": [
    {
      "surface": "weekday",
      "lemma": "weekday",
      "status": "unknown",
      "lexicon_entry_id": "lex-512",
      "pt_br_gloss": "dia de semana",
      "cefr_level": "A2",
      "sentence_index": 0
    }
  ],
  "sentences": [
    {
      "index": 0,
      "text_en": "Every weekday, Lucas wakes up at six thirty...",
      "unknown_lemmas": ["weekday"]
    }
  ]
}
```

#### `POST /api/v1/readings/{id}/mine`
Request:
```json
{
  "profile_id": "prof-1",
  "sentence_text": "Every weekday, Lucas wakes up at six thirty and opens the bedroom window.",
  "target_lemma": "weekday",
  "pt_br_gloss": "dia de semana",
  "translation_pt": "Todo dia de semana, Lucas acorda às seis e meia e abre a janela do quarto."
}
```
Response `201`:
```json
{
  "reading_id": "starter-a1-daily-routine",
  "lexicon_entry_id": "lex-512",
  "sentence_id": "sent-901",
  "card_id": "card-901",
  "target_lemma": "weekday"
}
```

### 2.7 Speech (TTS & ASR Assessment)

#### `GET /api/v1/speech/capabilities`
Response `200`:
```json
{
  "tts": {
    "available": true,
    "engine": "piper",
    "voices": ["en_US-lessac-medium"],
    "browser_fallback": true
  },
  "asr": {
    "available": false,
    "engine": "whisper-cli",
    "reason": "whisper binary or model not found; manual transcript fallback enabled"
  }
}
```

#### `GET /api/v1/speech/tts?text=<url-encoded>&voice=<optional>&rate=1.0`
- Response `200`: `audio/wav` binary stream with `X-TTS-Engine` and `X-Cache: HIT|MISS` headers.
- Response `503`: standard error envelope with `code: "TTS_UNAVAILABLE"` (frontend falls back to Web Speech API).

#### `POST /api/v1/speech/assess`
Request:
```json
{
  "profile_id": "prof-1",
  "card_id": "card-1",
  "reference_text": "Let's check the schedule before booking the call.",
  "audio_base64": null,
  "audio_mime": "audio/webm",
  "transcript_override": "lets check the schedule before booking the call"
}
```
Response `200`:
```json
{
  "assessment_id": "asr-12",
  "reference_text": "Let's check the schedule before booking the call.",
  "transcript": "lets check the schedule before booking the call",
  "engine": "transcript_override",
  "wer": 0.0,
  "cer": 0.0,
  "pronunciation_score": 1.0,
  "word_diffs": [
    { "expected": "schedule", "actual": "schedule", "status": "ok" }
  ]
}
```

### 2.8 Missions

#### `GET /api/v1/missions?profile_id=<id>`
Response `200`:
```json
{
  "missions": [
    {
      "id": "mission-work-standup",
      "slug": "work-standup",
      "title": "Daily Standup Clarity",
      "description": "Report yesterday's progress, today's plan, and blockers concisely.",
      "cefr_level": "A2",
      "domain": "work_standup",
      "target_lemmas": ["update", "blocker", "review", "priority"],
      "is_custom": false,
      "progress": {
        "status": "in_progress",
        "completed_steps": 2,
        "total_steps": 5,
        "mastery_score": 0.64
      }
    }
  ]
}
```

### 2.9 AI Coach Assistant & Proposals

#### `GET /api/v1/assistant/capabilities`
Response `200`:
```json
{
  "available": true,
  "provider": "openai_compatible",
  "base_url": "http://127.0.0.1:11434/v1",
  "model": "qwen2.5:7b-instruct",
  "mcp_tools_enabled": true,
  "deterministic_fallback": true
}
```

#### `GET /api/v1/assistant/threads?profile_id=<id>`
Response `200`: `{ "threads": [ { "id", "profile_id", "title", "created_at", "updated_at" } ] }`

#### `POST /api/v1/assistant/threads`
Request: `{ "profile_id": "prof-1", "title": "Prep for standup", "context": {} }`
Response `201`: `{ "thread": { "id", "profile_id", "title", "context", "created_at", "updated_at" } }`

#### `GET /api/v1/assistant/threads/{id}`
Response `200`:
```json
{
  "thread": { "id": "thr-1", "profile_id": "prof-1", "title": "Prep for standup", "created_at": "...", "updated_at": "..." },
  "messages": [
    {
      "id": "msg-1",
      "role": "assistant",
      "content": "Here is your standup focus plan.",
      "visual_blocks": [],
      "tool_calls": [],
      "created_at": "..."
    }
  ],
  "proposals": [
    {
      "id": "prop-1",
      "proposal_type": "create_mission",
      "title": "Standup Blocker Phrases",
      "summary": "Add a 4-step micro-mission for reporting blockers.",
      "payload": {},
      "status": "pending",
      "created_at": "..."
    }
  ]
}
```

#### `DELETE /api/v1/assistant/threads/{id}`
Response `200`: `{ "deleted": true, "id": "thr-1" }`

#### `POST /api/v1/assistant/threads/{id}/turn`
Request:
```json
{
  "content": "Build me a 10-minute session for my weak work words.",
  "mode": "coach"
}
```
Response `200`:
```json
{
  "user_message": { "id": "msg-2", "role": "user", "content": "...", "created_at": "..." },
  "assistant_message": {
    "id": "msg-3",
    "role": "assistant",
    "content": "...",
    "visual_blocks": [],
    "tool_calls": [ { "name": "get_weak_words", "arguments": {}, "ok": true } ],
    "model": "qwen2.5:7b-instruct",
    "latency_ms": 420,
    "created_at": "..."
  },
  "proposals": []
}
```

#### `POST /api/v1/assistant/proposals/{id}/approve`
Response `200`:
```json
{
  "proposal_id": "prop-1",
  "status": "approved",
  "applied_result": { "created_id": "mission-custom-1", "kind": "mission" },
  "resolved_at": "2026-12-22T19:35:00Z"
}
```

#### `POST /api/v1/assistant/proposals/{id}/reject`
Request (optional): `{ "reason": "Too advanced for today" }`
Response `200`:
```json
{
  "proposal_id": "prop-1",
  "status": "rejected",
  "resolved_at": "2026-12-22T19:35:00Z"
}
```

---

## 3. MCP JSON-RPC 2.0 Server (`wb-server mcp`)

Transport: newline-delimited JSON-RPC 2.0 over `stdin`/`stdout` (logs strictly to `stderr`).
Supported methods: `initialize`, `notifications/initialized`, `tools/list`, `tools/call`.

### 3.1 Tool Registry (12 Tools)

| # | Tool Name | Access | Input Schema (`properties`, required marked `*`) | Output Summary |
|---|---|---|---|---|
| 1 | `get_learner_snapshot` | Read | `profile_id?: string` | Profile settings, due/new counts, streak, retention, active mission, CEFR summary |
| 2 | `get_due_queue` | Read | `profile_id?: string`, `limit?: integer (1..50, default 15)`, `domain?: string` | Ordered list of due FSRS cards with lemma, gloss, due_at, stability, difficulty |
| 3 | `get_weak_words` | Read | `profile_id?: string`, `limit?: integer (1..50, default 10)` | Highest-lapse / lowest-retrievability lexicon entries with error counts |
| 4 | `get_skill_graph` | Read | `profile_id?: string`, `category?: "lexicon"\|"grammar"\|"domain"\|"speech"` | Skill edges with `mastery_score`, `exposure_count`, `error_count` |
| 5 | `search_lexicon_fts` | Read | `query*: string`, `cefr_level?: string`, `domain?: string`, `limit?: integer (1..50, default 10)` | Ranked FTS5 matches from `lexicon_fts` joined with `lexicon_entries` |
| 6 | `get_calibration_report` | Read | `profile_id?: string`, `days?: integer (7..365, default 90)` | Target vs observed retention, Brier/RMSE bins, log-loss, sample size |
| 7 | `list_missions` | Read | `profile_id?: string`, `cefr_level?: string`, `domain?: string` | Missions with per-profile `mission_progress` |
| 8 | `build_custom_session` | Proposal / Plan | `profile_id?: string`, `focus*: string`, `card_count?: integer (3..30, default 10)`, `cefr_level?: string`, `include_speaking?: boolean` | Curated session plan (card IDs + rationale); creates `custom_session` proposal when called from assistant |
| 9 | `create_study_mission` | Mutating / Proposal | `profile_id?: string`, `title*: string`, `description*: string`, `cefr_level*: string`, `domain*: string`, `target_lemmas*: string[]`, `propose_only?: boolean` | Creates mission (or pending `create_mission` proposal when `propose_only=true`) |
| 10 | `import_reading_text` | Mutating / Proposal | `profile_id?: string`, `title*: string`, `body*: string`, `cefr_level?: string`, `domain?: string`, `glossary?: Record<string,string>`, `propose_only?: boolean` | Imports passage + returns `i+1` coverage analysis (or pending `reading_import` proposal) |
| 11 | `mine_sentence_card` | Mutating / Proposal | `profile_id?: string`, `reading_id?: string`, `sentence_text*: string`, `target_lemma*: string`, `pt_br_gloss*: string`, `translation_pt*: string`, `propose_only?: boolean` | Creates sentence + FSRS card (or pending `mine_card` proposal) |
| 12 | `propose_sentence_variants` | Proposal | `profile_id?: string`, `lemma*: string`, `cefr_level?: string`, `count?: integer (1..5, default 3)`, `domain?: string` | Generates contextual cloze/example sentence variants as a pending `sentence_variants` proposal |

---

## 4. `wb-visual` JSON Schema

Assistant responses may attach structured visual blocks (either inside `assistant_messages.visual_blocks` or fenced as ```` ```wb-visual ```` JSON in markdown). Every block MUST validate against this discriminated union on `"kind"`:

```json
{
  "version": 1,
  "kind": "metrics | steps | comparison | bars",
  "title": "Short heading",
  "subtitle": "Optional one-line context"
}
```

### 4.1 `metrics`
```json
{
  "version": 1,
  "kind": "metrics",
  "title": "Weekly Retention",
  "subtitle": "Last 14 days",
  "items": [
    { "label": "Observed Retention", "value": "91%", "delta": "+3%", "tone": "positive" },
    { "label": "Due Queue", "value": "14", "delta": "-4", "tone": "neutral" }
  ]
}
```
(`tone`: `"positive" | "warning" | "negative" | "neutral"`.)

### 4.2 `steps`
```json
{
  "version": 1,
  "kind": "steps",
  "title": "10-Minute Standup Drill",
  "steps": [
    { "step": 1, "label": "Warmup", "detail": "Review 5 weak work verbs", "status": "done" },
    { "step": 2, "label": "Cloze Recall", "detail": "Complete 5 standup sentences", "status": "active" },
    { "step": 3, "label": "Speak Aloud", "detail": "Record a 30s status update", "status": "pending" }
  ]
}
```
(`status`: `"done" | "active" | "pending"`.)

### 4.3 `comparison`
```json
{
  "version": 1,
  "kind": "comparison",
  "title": "Confusable Pair: Borrow vs Lend",
  "columns": ["Word", "Direction", "Example"],
  "rows": [
    ["borrow", "Take temporarily", "Can I borrow your charger?"],
    ["lend", "Give temporarily", "I can lend you my charger."]
  ]
}
```

### 4.4 `bars`
```json
{
  "version": 1,
  "kind": "bars",
  "title": "Mastery by Domain",
  "unit": "%",
  "max": 100,
  "bars": [
    { "label": "Daily Routine", "value": 88, "tone": "positive" },
    { "label": "Work Standup", "value": 64, "tone": "neutral" },
    { "label": "Travel", "value": 42, "tone": "warning" }
  ]
}
```

---

## 5. v2.1 SOTA Pedagogy & SLA Extensions (Additive)

### 5.1 Additive SQLite Tables (`002_sota_pedagogy`)
- `placement_sessions`: tracks adaptive 2PL IRT placement state (`state_json`, `estimated_cefr`, `recommended_rank_floor`, `words_marked_familiar`, `completed`, `created_at`, `completed_at`).
- `strand_logs`: tracks Paul Nation's Four Strands telemetry (`profile_id`, `strand IN ('meaning_input','meaning_output','language_focused','fluency')`, `duration_seconds`, `source`, `created_at`) with index `(profile_id, created_at)`.
- `fluency_runs`: tracks 4-3-2 speaking fluency runs (`topic`, `mode`, `rounds_json`, `wpm_delta_pct`, `pause_reduction_pct`, `created_at`).

### 5.2 New & Upgraded REST Endpoints (v2.1)
- `POST /api/v1/placement/start` → `200`: starts an IRT 2PL diagnostic session (`{ session_id, question_number, total_questions, theta, se, estimated_cefr, probe }`).
- `POST /api/v1/placement/answer` → `200`: grades a probe (`{ session_id, probe_id, selected_option, latency_ms? }`), updates `theta`/`se`, and on completion updates profile CEFR + seeds unreviewed FSRS familiar frontier (`{ session_id, correct, correct_option, explanation_pt, theta, se, estimated_cefr, question_number, total_questions, completed, next_probe?, summary? }`).
- `GET /api/v1/strands/balance?profile_id=&days=7` → `200`: Paul Nation's Four Strands 25/25/25/25 balance (`FourStrandsBalance`).
- `GET /api/v1/study/contrastive-drills?profile_id=&limit=12` → `200`: curated PT-BR → EN L1 interference drills (`{ drills }`).
- `GET /api/v1/study/fluency-sprint?profile_id=&limit=20` → `200`: familiar/high-stability automaticity queue (`{ items, target_seconds }`).
- `POST /api/v1/study/harvest-error` → `201`: harvests a Roleplay or L1 error into a due-now FSRS-6 card (`{ card_id, lexicon_entry_id, sentence_id, target_lemma, natural_text, due_at }`).
- `GET /api/v1/speech/shadowing-queue?profile_id=&limit=8` → `200`: personalized FSRS weak/due shadowing queue with `connected_speech` cues (`{ items }`).
- `POST /api/v1/speech/fluency-432` → `201`: persists a 4-3-2 speaking run and logs `"fluency"` strand (`{ run_id, id, wpm_delta_pct, pause_reduction_pct, feedback_pt, ... }`).
- `POST /api/v1/readings/generate-i-plus-1` → `201`: weaves 5–8 due/weak FSRS lemmas into a ~120-word English story via `AiGateway::generate_i_plus_1_story`, saves into `readings`, analyzes with `chunks`, logs `"meaning_input"`, and returns `{ reading, woven_lemmas, target_lemmas_used, coverage_pct, provider, rationale_pt, chunks }`.
- Upgraded existing endpoints:
  - `GET /api/v1/study/next`: adds `fading_stage`, `exercise_kind`, `chunk_tiles`, `why_now`, `connected_speech`, plus `mode=chunk_assembly|fluency`.
  - `POST /api/v1/study/answer`: adds `constraints`, `hint`, `storyboard`, `l1_trap`, atomic `strand_logs`, and `±5%` interval fuzzing for `>= 7d`.
  - `GET /api/v1/readings/{id}/analyze`: adds `chunks` and logs `"meaning_input"` strand.
  - `GET /api/v1/progress`: adds `four_strands`, `fsrs_workload_curve`, and `placement_summary`.
  - `POST /api/v1/assistant/threads/{id}/turn`: adds `harvestable_errors` (deterministic PT-BR L1 trap detection + optional `wb-recast` extraction) and logs `"meaning_output"` on roleplay/mission turns.

### 5.3 MCP Tool Expansion (12 → 14 Allowlisted Tools)
- `get_four_strands_balance` (`Read`): returns Paul Nation's Four Strands balance over `days` (default 7).
- `generate_i_plus_1_story` (`LocalWrite`, respects `propose_only` & `assistant_origin`): generates and persists a personalized `i+1` reading weaving 5–8 due/weak FSRS lemmas, with `mcp_audit_logs` receipt.
