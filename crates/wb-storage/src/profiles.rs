//! Profile CRUD, switching, preferences (intensity/theme), and full JSON export (no secrets).

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::db::{new_id, now_iso, Database};
use crate::error::{Result, StorageError};

/// Learner profile row (`profiles` table).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub native_lang: String,
    pub target_lang: String,
    pub cefr_target: String,
    pub daily_new_limit: i64,
    pub daily_review_limit: i64,
    pub desired_retention: f64,
    pub active_mission_id: Option<String>,
    pub intensity: String,
    pub theme: String,
    pub is_active: bool,
    pub created_at: String,
    pub updated_at: String,
}

/// Payload for creating a new profile (`POST /api/v1/profiles`).
#[derive(Debug, Clone, Deserialize)]
pub struct CreateProfileInput {
    pub name: String,
    #[serde(default = "default_native_lang")]
    pub native_lang: String,
    #[serde(default = "default_target_lang")]
    pub target_lang: String,
    #[serde(default = "default_cefr_target")]
    pub cefr_target: String,
    #[serde(default = "default_daily_new_limit")]
    pub daily_new_limit: i64,
    #[serde(default = "default_daily_review_limit")]
    pub daily_review_limit: i64,
    #[serde(default = "default_desired_retention")]
    pub desired_retention: f64,
    #[serde(default = "default_intensity")]
    pub intensity: String,
    #[serde(default = "default_theme")]
    pub theme: String,
}

fn default_native_lang() -> String {
    "pt-BR".to_string()
}
fn default_target_lang() -> String {
    "en".to_string()
}
fn default_cefr_target() -> String {
    "B1".to_string()
}
fn default_daily_new_limit() -> i64 {
    15
}
fn default_daily_review_limit() -> i64 {
    100
}
fn default_desired_retention() -> f64 {
    0.90
}
fn default_intensity() -> String {
    "balanced".to_string()
}
fn default_theme() -> String {
    "parchment".to_string()
}

/// Partial update payload (`PATCH /api/v1/profiles/{id}`).
#[derive(Debug, Clone, Default, Deserialize)]
pub struct UpdateProfileInput {
    pub name: Option<String>,
    pub cefr_target: Option<String>,
    pub daily_new_limit: Option<i64>,
    pub daily_review_limit: Option<i64>,
    pub desired_retention: Option<f64>,
    pub active_mission_id: Option<Option<String>>,
    pub intensity: Option<String>,
    pub theme: Option<String>,
    pub is_active: Option<bool>,
}

/// Full portable JSON export (`GET /api/v1/profiles/{id}/export`, `wordbridge-export-v2`).
/// Contains zero secrets or API credentials.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProfileExport {
    pub schema_version: String,
    pub exported_at: String,
    pub profile: Profile,
    pub fsrs_cards: Vec<serde_json::Value>,
    pub review_logs: Vec<serde_json::Value>,
    pub readings: Vec<serde_json::Value>,
    pub mission_progress: Vec<serde_json::Value>,
    pub skill_edges: Vec<serde_json::Value>,
}

fn row_to_profile(row: &rusqlite::Row<'_>) -> rusqlite::Result<Profile> {
    Ok(Profile {
        id: row.get(0)?,
        name: row.get(1)?,
        native_lang: row.get(2)?,
        target_lang: row.get(3)?,
        cefr_target: row.get(4)?,
        daily_new_limit: row.get(5)?,
        daily_review_limit: row.get(6)?,
        desired_retention: row.get(7)?,
        active_mission_id: row.get(8)?,
        intensity: row.get(9)?,
        theme: row.get(10)?,
        is_active: row.get::<_, i64>(11)? != 0,
        created_at: row.get(12)?,
        updated_at: row.get(13)?,
    })
}

const SELECT_PROFILE_COLS: &str = "id, name, native_lang, target_lang, cefr_target, \
    daily_new_limit, daily_review_limit, desired_retention, active_mission_id, \
    intensity, theme, is_active, created_at, updated_at";

/// List all profiles ordered with active profile first, then creation time.
pub fn list_profiles(db: &Database) -> Result<Vec<Profile>> {
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(&format!(
            "SELECT {SELECT_PROFILE_COLS} FROM profiles ORDER BY is_active DESC, created_at ASC"
        ))?;
        let rows = stmt.query_map([], row_to_profile)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    })
}

/// Fetch a profile by ID.
pub fn get_profile(db: &Database, profile_id: &str) -> Result<Profile> {
    db.with_conn(|conn| {
        conn.query_row(
            &format!("SELECT {SELECT_PROFILE_COLS} FROM profiles WHERE id = ?1"),
            [profile_id],
            row_to_profile,
        )
        .optional()?
        .ok_or_else(|| StorageError::NotFound(format!("Profile {profile_id} not found")))
    })
}

/// Fetch the currently active profile, falling back to the earliest created profile.
pub fn get_active_profile(db: &Database) -> Result<Profile> {
    db.with_conn(|conn| {
        conn.query_row(
            &format!(
                "SELECT {SELECT_PROFILE_COLS} FROM profiles ORDER BY is_active DESC, created_at ASC LIMIT 1"
            ),
            [],
            row_to_profile,
        )
        .optional()?
        .ok_or_else(|| StorageError::NotFound("No profiles exist".to_string()))
    })
}

/// Resolve an optional `profile_id` to an existing profile ID (defaulting to the active profile).
pub fn resolve_profile_id(db: &Database, profile_id: Option<&str>) -> Result<String> {
    match profile_id.map(str::trim).filter(|s| !s.is_empty()) {
        Some(id) => {
            let p = get_profile(db, id)?;
            Ok(p.id)
        }
        None => Ok(get_active_profile(db)?.id),
    }
}

/// Create a new profile and validate constraints.
pub fn create_profile(db: &Database, input: CreateProfileInput) -> Result<Profile> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err(StorageError::Validation(
            "Profile name must not be empty".to_string(),
        ));
    }
    validate_intensity(&input.intensity)?;
    validate_retention(input.desired_retention)?;

    let id = new_id("prof");
    let now = now_iso();

    db.with_tx(|tx| {
        let count: i64 = tx.query_row("SELECT COUNT(*) FROM profiles", [], |r| r.get(0))?;
        let is_active = if count == 0 { 1 } else { 0 };
        tx.execute(
            "INSERT INTO profiles
             (id, name, native_lang, target_lang, cefr_target, daily_new_limit,
              daily_review_limit, desired_retention, active_mission_id, intensity,
              theme, is_active, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL, ?9, ?10, ?11, ?12, ?12)",
            params![
                id,
                name,
                input.native_lang,
                input.target_lang,
                input.cefr_target,
                input.daily_new_limit.max(1),
                input.daily_review_limit.max(1),
                input.desired_retention,
                input.intensity,
                input.theme,
                is_active,
                now,
            ],
        )?;
        Ok(())
    })?;

    get_profile(db, &id)
}

/// Update mutable profile fields including intensity, theme, limits, and active flag.
pub fn update_profile(
    db: &Database,
    profile_id: &str,
    input: UpdateProfileInput,
) -> Result<Profile> {
    let mut existing = get_profile(db, profile_id)?;
    if let Some(name) = input.name {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err(StorageError::Validation(
                "Profile name must not be empty".to_string(),
            ));
        }
        existing.name = trimmed.to_string();
    }
    if let Some(cefr) = input.cefr_target {
        existing.cefr_target = cefr;
    }
    if let Some(limit) = input.daily_new_limit {
        existing.daily_new_limit = limit.max(1);
    }
    if let Some(limit) = input.daily_review_limit {
        existing.daily_review_limit = limit.max(1);
    }
    if let Some(ret) = input.desired_retention {
        validate_retention(ret)?;
        existing.desired_retention = ret;
    }
    if let Some(mission_opt) = input.active_mission_id {
        existing.active_mission_id = mission_opt;
    }
    if let Some(intensity) = input.intensity {
        validate_intensity(&intensity)?;
        existing.intensity = intensity;
    }
    if let Some(theme) = input.theme {
        existing.theme = theme;
    }
    let switch_active = input.is_active.unwrap_or(false);
    let now = now_iso();

    db.with_tx(|tx| {
        if switch_active {
            tx.execute("UPDATE profiles SET is_active = 0", [])?;
            existing.is_active = true;
        }
        tx.execute(
            "UPDATE profiles
             SET name = ?1, cefr_target = ?2, daily_new_limit = ?3,
                 daily_review_limit = ?4, desired_retention = ?5,
                 active_mission_id = ?6, intensity = ?7, theme = ?8,
                 is_active = ?9, updated_at = ?10
             WHERE id = ?11",
            params![
                existing.name,
                existing.cefr_target,
                existing.daily_new_limit,
                existing.daily_review_limit,
                existing.desired_retention,
                existing.active_mission_id,
                existing.intensity,
                existing.theme,
                if existing.is_active { 1 } else { 0 },
                now,
                profile_id,
            ],
        )?;
        Ok(())
    })?;

    get_profile(db, profile_id)
}

/// Switch the active local profile atomically.
pub fn switch_active_profile(db: &Database, profile_id: &str) -> Result<Profile> {
    update_profile(
        db,
        profile_id,
        UpdateProfileInput {
            is_active: Some(true),
            ..Default::default()
        },
    )
}

/// Delete a profile by ID (cascades learner cards, logs, threads, proposals).
pub fn delete_profile(db: &Database, profile_id: &str) -> Result<bool> {
    let deleted = db.with_tx(|tx| {
        let rows = tx.execute("DELETE FROM profiles WHERE id = ?1", [profile_id])?;
        if rows > 0 {
            let active_count: i64 = tx.query_row(
                "SELECT COUNT(*) FROM profiles WHERE is_active = 1",
                [],
                |r| r.get(0),
            )?;
            if active_count == 0 {
                tx.execute(
                    "UPDATE profiles SET is_active = 1
                     WHERE id = (SELECT id FROM profiles ORDER BY created_at ASC LIMIT 1)",
                    [],
                )?;
            }
        }
        Ok(rows > 0)
    })?;
    if !deleted {
        return Err(StorageError::NotFound(format!(
            "Profile {profile_id} not found"
        )));
    }
    Ok(true)
}

/// Export a learner profile and all learner-owned state as `wordbridge-export-v2` JSON (no secrets).
pub fn export_profile_json(db: &Database, profile_id: &str) -> Result<ProfileExport> {
    let profile = get_profile(db, profile_id)?;

    db.with_conn(|conn| {
        let fsrs_cards = query_json_rows(
            conn,
            "SELECT id, profile_id, lexicon_entry_id, sentence_id, card_type, state,
                    stability, difficulty, elapsed_days, scheduled_days, reps, lapses,
                    last_review_at, due_at, suspended, created_at, updated_at
             FROM fsrs_cards WHERE profile_id = ?1 ORDER BY created_at ASC",
            profile_id,
            |row| {
                Ok(serde_json::json!({
                    "id": row.get::<_, String>(0)?,
                    "profile_id": row.get::<_, String>(1)?,
                    "lexicon_entry_id": row.get::<_, String>(2)?,
                    "sentence_id": row.get::<_, Option<String>>(3)?,
                    "card_type": row.get::<_, String>(4)?,
                    "state": row.get::<_, String>(5)?,
                    "stability": row.get::<_, f64>(6)?,
                    "difficulty": row.get::<_, f64>(7)?,
                    "elapsed_days": row.get::<_, f64>(8)?,
                    "scheduled_days": row.get::<_, f64>(9)?,
                    "reps": row.get::<_, i64>(10)?,
                    "lapses": row.get::<_, i64>(11)?,
                    "last_review_at": row.get::<_, Option<String>>(12)?,
                    "due_at": row.get::<_, String>(13)?,
                    "suspended": row.get::<_, i64>(14)? != 0,
                    "created_at": row.get::<_, String>(15)?,
                    "updated_at": row.get::<_, String>(16)?,
                }))
            },
        )?;

        let review_logs = query_json_rows(
            conn,
            "SELECT id, profile_id, card_id, rating, mode, response_text, expected_text,
                    score, latency_ms, stability_before, stability_after,
                    difficulty_before, difficulty_after, scheduled_days, reviewed_at
             FROM review_logs WHERE profile_id = ?1 ORDER BY reviewed_at ASC",
            profile_id,
            |row| {
                Ok(serde_json::json!({
                    "id": row.get::<_, String>(0)?,
                    "profile_id": row.get::<_, String>(1)?,
                    "card_id": row.get::<_, String>(2)?,
                    "rating": row.get::<_, i64>(3)?,
                    "mode": row.get::<_, String>(4)?,
                    "response_text": row.get::<_, Option<String>>(5)?,
                    "expected_text": row.get::<_, Option<String>>(6)?,
                    "score": row.get::<_, f64>(7)?,
                    "latency_ms": row.get::<_, i64>(8)?,
                    "stability_before": row.get::<_, f64>(9)?,
                    "stability_after": row.get::<_, f64>(10)?,
                    "difficulty_before": row.get::<_, f64>(11)?,
                    "difficulty_after": row.get::<_, f64>(12)?,
                    "scheduled_days": row.get::<_, f64>(13)?,
                    "reviewed_at": row.get::<_, String>(14)?,
                }))
            },
        )?;

        let readings = query_json_rows(
            conn,
            "SELECT id, profile_id, title, cefr_level, domain, body, glossary_json,
                    word_count, source, created_at, updated_at
             FROM readings WHERE profile_id = ?1 ORDER BY created_at ASC",
            profile_id,
            |row| {
                let glossary_str: String = row.get(6)?;
                let glossary: serde_json::Value =
                    serde_json::from_str(&glossary_str).unwrap_or_else(|_| serde_json::json!({}));
                Ok(serde_json::json!({
                    "id": row.get::<_, String>(0)?,
                    "profile_id": row.get::<_, Option<String>>(1)?,
                    "title": row.get::<_, String>(2)?,
                    "cefr_level": row.get::<_, String>(3)?,
                    "domain": row.get::<_, String>(4)?,
                    "body": row.get::<_, String>(5)?,
                    "glossary": glossary,
                    "word_count": row.get::<_, i64>(7)?,
                    "source": row.get::<_, String>(8)?,
                    "created_at": row.get::<_, String>(9)?,
                    "updated_at": row.get::<_, String>(10)?,
                }))
            },
        )?;

        let mission_progress = query_json_rows(
            conn,
            "SELECT id, profile_id, mission_id, status, completed_steps, total_steps,
                    mastery_score, started_at, completed_at, updated_at
             FROM mission_progress WHERE profile_id = ?1 ORDER BY updated_at ASC",
            profile_id,
            |row| {
                Ok(serde_json::json!({
                    "id": row.get::<_, String>(0)?,
                    "profile_id": row.get::<_, String>(1)?,
                    "mission_id": row.get::<_, String>(2)?,
                    "status": row.get::<_, String>(3)?,
                    "completed_steps": row.get::<_, i64>(4)?,
                    "total_steps": row.get::<_, i64>(5)?,
                    "mastery_score": row.get::<_, f64>(6)?,
                    "started_at": row.get::<_, Option<String>>(7)?,
                    "completed_at": row.get::<_, Option<String>>(8)?,
                    "updated_at": row.get::<_, String>(9)?,
                }))
            },
        )?;

        let skill_edges = query_json_rows(
            conn,
            "SELECT id, profile_id, skill_key, category, mastery_score, exposure_count,
                    error_count, last_practiced_at, updated_at
             FROM skill_edges WHERE profile_id = ?1 ORDER BY skill_key ASC",
            profile_id,
            |row| {
                Ok(serde_json::json!({
                    "id": row.get::<_, String>(0)?,
                    "profile_id": row.get::<_, String>(1)?,
                    "skill_key": row.get::<_, String>(2)?,
                    "category": row.get::<_, String>(3)?,
                    "mastery_score": row.get::<_, f64>(4)?,
                    "exposure_count": row.get::<_, i64>(5)?,
                    "error_count": row.get::<_, i64>(6)?,
                    "last_practiced_at": row.get::<_, Option<String>>(7)?,
                    "updated_at": row.get::<_, String>(8)?,
                }))
            },
        )?;

        Ok(ProfileExport {
            schema_version: "wordbridge-export-v2".to_string(),
            exported_at: now_iso(),
            profile,
            fsrs_cards,
            review_logs,
            readings,
            mission_progress,
            skill_edges,
        })
    })
}

fn query_json_rows<F>(
    conn: &rusqlite::Connection,
    sql: &str,
    profile_id: &str,
    mapper: F,
) -> Result<Vec<serde_json::Value>>
where
    F: FnMut(&rusqlite::Row<'_>) -> rusqlite::Result<serde_json::Value>,
{
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map([profile_id], mapper)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

fn validate_intensity(intensity: &str) -> Result<()> {
    match intensity {
        "light" | "balanced" | "intensive" => Ok(()),
        other => Err(StorageError::Validation(format!(
            "Invalid intensity '{other}'; expected light, balanced, or intensive"
        ))),
    }
}

fn validate_retention(ret: f64) -> Result<()> {
    if !(0.70..=0.98).contains(&ret) {
        return Err(StorageError::Validation(format!(
            "desired_retention {ret} out of valid range [0.70, 0.98]"
        )));
    }
    Ok(())
}
