//! Embedded SQLite schema migrations tracked in `schema_migrations`.
//!
//! Implements all 15 core tables + `lexicon_fts` FTS5 virtual table + sync triggers
//! from `docs/V2_CONTRACTS.md`, plus reference tables for competencies, frequency ranks,
//! installed content packs, append-only learning events, custom sessions, and MCP audit receipts.

use rusqlite::Connection;

use crate::error::Result;

/// A single versioned SQL migration.
pub struct Migration {
    pub version: i64,
    pub name: &'static str,
    pub sql: &'static str,
}

/// Ordered list of all embedded schema migrations.
pub const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        name: "001_initial_v2_schema",
        sql: SCHEMA_V1_SQL,
    },
    Migration {
        version: 2,
        name: "002_sota_pedagogy",
        sql: SCHEMA_V2_SOTA_PEDAGOGY_SQL,
    },
];

/// Ensure `schema_migrations` exists and apply all pending migrations inside transactions.
/// Returns the number of newly applied migrations.
pub fn apply_migrations(conn: &mut Connection) -> Result<usize> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at TEXT NOT NULL
        );",
    )?;

    let mut applied_count = 0usize;
    for migration in MIGRATIONS {
        let already_applied: i64 = conn.query_row(
            "SELECT COUNT(*) FROM schema_migrations WHERE version = ?1",
            [migration.version],
            |row| row.get(0),
        )?;
        if already_applied > 0 {
            continue;
        }

        let tx = conn.transaction()?;
        tx.execute_batch(migration.sql)?;
        let now = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
        tx.execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, ?3)",
            rusqlite::params![migration.version, migration.name, now],
        )?;
        tx.commit()?;
        applied_count += 1;
    }

    Ok(applied_count)
}

/// Return all applied migration versions.
pub fn applied_versions(conn: &Connection) -> Result<Vec<i64>> {
    let mut stmt = conn.prepare("SELECT version FROM schema_migrations ORDER BY version ASC")?;
    let rows = stmt.query_map([], |row| row.get::<_, i64>(0))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

const SCHEMA_V1_SQL: &str = r#"
-- =============================================================================
-- 15 Core Tables (docs/V2_CONTRACTS.md §1.1)
-- =============================================================================

-- 1. profiles
CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    native_lang TEXT NOT NULL DEFAULT 'pt-BR',
    target_lang TEXT NOT NULL DEFAULT 'en',
    cefr_target TEXT NOT NULL DEFAULT 'B1',
    daily_new_limit INTEGER NOT NULL DEFAULT 15,
    daily_review_limit INTEGER NOT NULL DEFAULT 100,
    desired_retention REAL NOT NULL DEFAULT 0.90,
    active_mission_id TEXT REFERENCES missions(id) ON DELETE SET NULL,
    intensity TEXT NOT NULL DEFAULT 'balanced' CHECK(intensity IN ('light','balanced','intensive')),
    theme TEXT NOT NULL DEFAULT 'parchment',
    is_active INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 2. lexicon_entries
CREATE TABLE IF NOT EXISTS lexicon_entries (
    id TEXT PRIMARY KEY,
    lemma TEXT NOT NULL,
    display_text TEXT NOT NULL,
    pos TEXT NOT NULL,
    cefr_level TEXT NOT NULL,
    frequency_rank INTEGER,
    ngsl_band INTEGER,
    ipa TEXT,
    pt_br_gloss TEXT NOT NULL,
    definition_en TEXT NOT NULL,
    domain TEXT NOT NULL,
    example_en TEXT NOT NULL,
    example_pt TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'everyday_en_v3',
    created_at TEXT NOT NULL
);

-- 3. sentences
CREATE TABLE IF NOT EXISTS sentences (
    id TEXT PRIMARY KEY,
    lexicon_entry_id TEXT NOT NULL REFERENCES lexicon_entries(id) ON DELETE CASCADE,
    reading_id TEXT REFERENCES readings(id) ON DELETE SET NULL,
    text_en TEXT NOT NULL,
    text_pt TEXT NOT NULL,
    cloze_target TEXT NOT NULL,
    cefr_level TEXT NOT NULL,
    domain TEXT NOT NULL,
    audio_hash TEXT,
    source TEXT NOT NULL DEFAULT 'curated',
    created_at TEXT NOT NULL
);

-- 4. fsrs_cards
CREATE TABLE IF NOT EXISTS fsrs_cards (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    lexicon_entry_id TEXT NOT NULL REFERENCES lexicon_entries(id) ON DELETE CASCADE,
    sentence_id TEXT REFERENCES sentences(id) ON DELETE SET NULL,
    card_type TEXT NOT NULL CHECK(card_type IN ('recognition','recall','cloze','listening','speaking')),
    state TEXT NOT NULL CHECK(state IN ('new','learning','review','relearning')),
    stability REAL NOT NULL DEFAULT 0.0,
    difficulty REAL NOT NULL DEFAULT 5.0,
    elapsed_days REAL NOT NULL DEFAULT 0.0,
    scheduled_days REAL NOT NULL DEFAULT 0.0,
    reps INTEGER NOT NULL DEFAULT 0,
    lapses INTEGER NOT NULL DEFAULT 0,
    last_review_at TEXT,
    due_at TEXT NOT NULL,
    suspended INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 5. review_logs
CREATE TABLE IF NOT EXISTS review_logs (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    card_id TEXT NOT NULL REFERENCES fsrs_cards(id) ON DELETE CASCADE,
    rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 4),
    mode TEXT NOT NULL,
    response_text TEXT,
    expected_text TEXT,
    score REAL NOT NULL,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    stability_before REAL NOT NULL,
    stability_after REAL NOT NULL,
    difficulty_before REAL NOT NULL,
    difficulty_after REAL NOT NULL,
    scheduled_days REAL NOT NULL,
    reviewed_at TEXT NOT NULL
);

-- 6. readings
CREATE TABLE IF NOT EXISTS readings (
    id TEXT PRIMARY KEY,
    profile_id TEXT REFERENCES profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    cefr_level TEXT NOT NULL,
    domain TEXT NOT NULL,
    body TEXT NOT NULL,
    glossary_json TEXT NOT NULL DEFAULT '{}',
    word_count INTEGER NOT NULL,
    source TEXT NOT NULL DEFAULT 'starter',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 7. reading_mined_cards
CREATE TABLE IF NOT EXISTS reading_mined_cards (
    id TEXT PRIMARY KEY,
    reading_id TEXT NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    sentence_id TEXT NOT NULL REFERENCES sentences(id) ON DELETE CASCADE,
    card_id TEXT NOT NULL REFERENCES fsrs_cards(id) ON DELETE CASCADE,
    target_lemma TEXT NOT NULL,
    mined_at TEXT NOT NULL
);

-- 8. missions
CREATE TABLE IF NOT EXISTS missions (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    cefr_level TEXT NOT NULL,
    domain TEXT NOT NULL,
    goal_json TEXT NOT NULL,
    target_lemmas_json TEXT NOT NULL,
    is_custom INTEGER NOT NULL DEFAULT 0,
    profile_id TEXT REFERENCES profiles(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
);

-- 9. mission_progress
CREATE TABLE IF NOT EXISTS mission_progress (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    mission_id TEXT NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK(status IN ('not_started','in_progress','completed')),
    completed_steps INTEGER NOT NULL DEFAULT 0,
    total_steps INTEGER NOT NULL DEFAULT 1,
    mastery_score REAL NOT NULL DEFAULT 0.0,
    started_at TEXT,
    completed_at TEXT,
    updated_at TEXT NOT NULL,
    UNIQUE(profile_id, mission_id)
);

-- 10. skill_edges
CREATE TABLE IF NOT EXISTS skill_edges (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    skill_key TEXT NOT NULL,
    category TEXT NOT NULL CHECK(category IN ('lexicon','grammar','domain','speech')),
    mastery_score REAL NOT NULL DEFAULT 0.0,
    exposure_count INTEGER NOT NULL DEFAULT 0,
    error_count INTEGER NOT NULL DEFAULT 0,
    last_practiced_at TEXT,
    updated_at TEXT NOT NULL,
    UNIQUE(profile_id, skill_key, category)
);

-- 11. speech_assessments
CREATE TABLE IF NOT EXISTS speech_assessments (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    card_id TEXT REFERENCES fsrs_cards(id) ON DELETE SET NULL,
    reference_text TEXT NOT NULL,
    transcript TEXT NOT NULL,
    wer REAL NOT NULL,
    cer REAL NOT NULL,
    pronunciation_score REAL NOT NULL,
    phoneme_feedback_json TEXT NOT NULL DEFAULT '[]',
    engine TEXT NOT NULL,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

-- 12. assistant_threads
CREATE TABLE IF NOT EXISTS assistant_threads (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    context_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 13. assistant_messages
CREATE TABLE IF NOT EXISTS assistant_messages (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL REFERENCES assistant_threads(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK(role IN ('user','assistant','tool','system')),
    content TEXT NOT NULL,
    visual_blocks_json TEXT NOT NULL DEFAULT '[]',
    tool_calls_json TEXT NOT NULL DEFAULT '[]',
    model TEXT,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

-- 14. assistant_proposals
CREATE TABLE IF NOT EXISTS assistant_proposals (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL REFERENCES assistant_threads(id) ON DELETE CASCADE,
    message_id TEXT REFERENCES assistant_messages(id) ON DELETE SET NULL,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    proposal_type TEXT NOT NULL CHECK(proposal_type IN ('create_mission','mine_card','sentence_variants','custom_session','reading_import')),
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')),
    resolved_at TEXT,
    created_at TEXT NOT NULL
);

-- 15. calibration_snapshots
CREATE TABLE IF NOT EXISTS calibration_snapshots (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    sample_size INTEGER NOT NULL,
    target_retention REAL NOT NULL,
    observed_retention REAL NOT NULL,
    rmse_bins REAL NOT NULL,
    log_loss REAL NOT NULL,
    recommended_w_json TEXT NOT NULL DEFAULT '[]',
    computed_at TEXT NOT NULL
);

-- =============================================================================
-- Required Secondary Indexes (docs/V2_CONTRACTS.md §1.1)
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_fsrs_cards_due
    ON fsrs_cards(profile_id, suspended, due_at);
CREATE INDEX IF NOT EXISTS idx_review_logs_profile_time
    ON review_logs(profile_id, reviewed_at DESC);
CREATE INDEX IF NOT EXISTS idx_lexicon_lemma
    ON lexicon_entries(lemma);
CREATE INDEX IF NOT EXISTS idx_sentences_lexicon
    ON sentences(lexicon_entry_id);
CREATE INDEX IF NOT EXISTS idx_assistant_messages_thread
    ON assistant_messages(thread_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_assistant_proposals_profile_status
    ON assistant_proposals(profile_id, status);

-- =============================================================================
-- Full-Text Search (docs/V2_CONTRACTS.md §1.2)
-- =============================================================================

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

CREATE TRIGGER IF NOT EXISTS lexicon_entries_ai AFTER INSERT ON lexicon_entries BEGIN
    INSERT INTO lexicon_fts(rowid, lemma, display_text, pt_br_gloss, definition_en, domain, example_en)
    VALUES (new.rowid, new.lemma, new.display_text, new.pt_br_gloss, new.definition_en, new.domain, new.example_en);
END;

CREATE TRIGGER IF NOT EXISTS lexicon_entries_ad AFTER DELETE ON lexicon_entries BEGIN
    INSERT INTO lexicon_fts(lexicon_fts, rowid, lemma, display_text, pt_br_gloss, definition_en, domain, example_en)
    VALUES ('delete', old.rowid, old.lemma, old.display_text, old.pt_br_gloss, old.definition_en, old.domain, old.example_en);
END;

CREATE TRIGGER IF NOT EXISTS lexicon_entries_au AFTER UPDATE ON lexicon_entries BEGIN
    INSERT INTO lexicon_fts(lexicon_fts, rowid, lemma, display_text, pt_br_gloss, definition_en, domain, example_en)
    VALUES ('delete', old.rowid, old.lemma, old.display_text, old.pt_br_gloss, old.definition_en, old.domain, old.example_en);
    INSERT INTO lexicon_fts(rowid, lemma, display_text, pt_br_gloss, definition_en, domain, example_en)
    VALUES (new.rowid, new.lemma, new.display_text, new.pt_br_gloss, new.definition_en, new.domain, new.example_en);
END;

-- =============================================================================
-- Operational & Reference Tables (Competencies, Frequency Ranks, Events, MCP)
-- =============================================================================

CREATE TABLE IF NOT EXISTS competencies (
    code TEXT PRIMARY KEY,
    language_code TEXT NOT NULL DEFAULT 'en',
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    cefr_level TEXT NOT NULL,
    modality TEXT NOT NULL,
    can_do_descriptor TEXT NOT NULL,
    concept_tags_json TEXT NOT NULL DEFAULT '[]',
    parent_code TEXT,
    sequence INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS competency_prerequisites (
    skill_code TEXT NOT NULL REFERENCES competencies(code) ON DELETE CASCADE,
    prerequisite_code TEXT NOT NULL REFERENCES competencies(code) ON DELETE CASCADE,
    recommended_mastery REAL NOT NULL DEFAULT 0.65,
    PRIMARY KEY (skill_code, prerequisite_code)
);

CREATE TABLE IF NOT EXISTS frequency_ranks (
    rank INTEGER PRIMARY KEY,
    word TEXT NOT NULL,
    corpus_count INTEGER NOT NULL DEFAULT 0,
    ngsl_rank INTEGER,
    ngsl_band INTEGER,
    ngsl_sfi REAL,
    pt_gloss_sample TEXT
);

CREATE INDEX IF NOT EXISTS idx_frequency_ranks_word ON frequency_ranks(word);

CREATE TABLE IF NOT EXISTS content_packs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    version TEXT NOT NULL,
    artifact TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    item_count INTEGER NOT NULL DEFAULT 0,
    installed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS learning_events (
    id TEXT PRIMARY KEY,
    schema_version TEXT NOT NULL DEFAULT 'pedagogy-event-v3',
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    card_id TEXT REFERENCES fsrs_cards(id) ON DELETE SET NULL,
    lexicon_entry_id TEXT REFERENCES lexicon_entries(id) ON DELETE SET NULL,
    skill_code TEXT,
    event_type TEXT NOT NULL,
    mode TEXT NOT NULL,
    rating INTEGER,
    score REAL,
    predicted_retrievability REAL,
    observed_recall INTEGER,
    hints_used INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 1,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_learning_events_profile_time
    ON learning_events(profile_id, created_at DESC);

CREATE TABLE IF NOT EXISTS custom_sessions (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    focus TEXT NOT NULL,
    card_ids_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mcp_audit_logs (
    id TEXT PRIMARY KEY,
    idempotency_key TEXT UNIQUE,
    profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
    tool_name TEXT NOT NULL,
    arguments_json TEXT NOT NULL DEFAULT '{}',
    result_json TEXT NOT NULL DEFAULT '{}',
    ok INTEGER NOT NULL DEFAULT 1,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mcp_audit_created
    ON mcp_audit_logs(created_at DESC);
"#;

const SCHEMA_V2_SOTA_PEDAGOGY_SQL: &str = r#"
-- =============================================================================
-- Migration 002: v2.1 SOTA Pedagogy & SLA Tables (strictly additive)
-- =============================================================================

-- 1. Adaptive IRT Placement Sessions
CREATE TABLE IF NOT EXISTS placement_sessions (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    state_json TEXT NOT NULL,
    estimated_cefr TEXT,
    recommended_rank_floor INTEGER,
    words_marked_familiar INTEGER NOT NULL DEFAULT 0,
    completed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    completed_at TEXT,
    FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_placement_sessions_profile_created
    ON placement_sessions(profile_id, created_at DESC);

-- 2. Nation's Four Strands Activity Logs
CREATE TABLE IF NOT EXISTS strand_logs (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    strand TEXT NOT NULL,
    duration_seconds REAL NOT NULL,
    source TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_strand_logs_profile_created
    ON strand_logs(profile_id, created_at);

-- 3. 4-3-2 Speaking Fluency Runs & Timed Fluency Drills
CREATE TABLE IF NOT EXISTS fluency_runs (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    run_type TEXT NOT NULL,
    topic TEXT NOT NULL,
    mode TEXT NOT NULL,
    rounds_json TEXT NOT NULL,
    wpm_delta_pct REAL NOT NULL,
    pause_reduction_pct REAL NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_fluency_runs_profile_created
    ON fluency_runs(profile_id, created_at DESC);
"#;
