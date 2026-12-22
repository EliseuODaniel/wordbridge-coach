//! Study loop (FSRS-6 queue, distractors, anti-repetition, atomic answer submission)
//! and sub-millisecond FTS5 lexicon search.

use chrono::{DateTime, Utc};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use wb_core::evaluator::{evaluate_answer, EvaluationInput};
use wb_core::fsrs::{CardState, FsrsCardState, FsrsConfig, FsrsScheduler, Rating};

use crate::db::{new_id, now_iso, Database};
use crate::error::{Result, StorageError};

pub use wb_core::fsrs::IntervalPreviews;

/// Supported study queue modes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StudyMode {
    Auto,
    Practice,
    Listening,
    Custom,
    All,
    Review,
    New,
    Mission,
}

impl StudyMode {
    pub fn parse(s: &str) -> Self {
        match s.trim().to_ascii_lowercase().as_str() {
            "practice" => Self::Practice,
            "listening" => Self::Listening,
            "custom" => Self::Custom,
            "all" => Self::All,
            "review" => Self::Review,
            "new" => Self::New,
            "mission" => Self::Mission,
            _ => Self::Auto,
        }
    }
}

/// Request parameters for `GET /api/v1/study/next`.
#[derive(Debug, Clone)]
pub struct StudyNextRequest {
    pub profile_id: String,
    pub mode: StudyMode,
    pub mission_id: Option<String>,
    pub custom_session_id: Option<String>,
    pub last_sentence_id: Option<String>,
    pub limit: usize,
}

/// Distractor choice for recognition / chunk-choice exercises.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DistractorOption {
    pub lexicon_entry_id: String,
    pub lemma: String,
    pub display_text: String,
    pub pt_br_gloss: String,
}

/// Single study queue item (`docs/V2_CONTRACTS.md §2.5`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudyQueueItem {
    pub card_id: String,
    pub lexicon_entry_id: String,
    pub sentence_id: String,
    pub card_type: String,
    pub state: String,
    pub lemma: String,
    pub display_text: String,
    pub ipa: Option<String>,
    pub cefr_level: String,
    pub domain: String,
    pub pt_br_gloss: String,
    pub definition_en: String,
    pub prompt_en: String,
    pub full_sentence_en: String,
    pub translation_pt: String,
    pub cloze_target: String,
    pub due_at: String,
    pub stability: f64,
    pub difficulty: f64,
    pub reps: i64,
    pub lapses: i64,
    pub interval_previews: IntervalPreviews,
    pub distractors: Vec<DistractorOption>,
}

/// Response for `GET /api/v1/study/next`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudyQueueResponse {
    pub queue_remaining: i64,
    pub items: Vec<StudyQueueItem>,
}

/// Request payload for `POST /api/v1/study/answer`.
#[derive(Debug, Clone, Deserialize)]
pub struct SubmitAnswerRequest {
    pub profile_id: String,
    pub card_id: String,
    #[serde(default = "default_answer_mode")]
    pub mode: String,
    pub response_text: Option<String>,
    /// Optional explicit FSRS rating (1=Again, 2=Hard, 3=Good, 4=Easy).
    pub rating: Option<i64>,
    #[serde(default)]
    pub latency_ms: i64,
    #[serde(default)]
    pub hints_used: i64,
    #[serde(default = "default_attempts")]
    pub attempts: i64,
}

fn default_answer_mode() -> String {
    "cloze".to_string()
}
fn default_attempts() -> i64 {
    1
}

/// Response payload for `POST /api/v1/study/answer`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubmitAnswerResult {
    pub card_id: String,
    pub review_log_id: String,
    pub learning_event_id: String,
    pub accepted: bool,
    pub score: f64,
    pub feedback: String,
    pub expected_text: String,
    pub applied_rating: i64,
    pub next_state: String,
    pub stability: f64,
    pub difficulty: f64,
    pub scheduled_days: f64,
    pub due_at: String,
}

/// Ranked FTS5 lexicon search hit.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LexiconSearchHit {
    pub id: String,
    pub lemma: String,
    pub display_text: String,
    pub pos: String,
    pub cefr_level: String,
    pub frequency_rank: Option<i64>,
    pub ngsl_band: Option<i64>,
    pub pt_br_gloss: String,
    pub definition_en: String,
    pub domain: String,
    pub example_en: String,
    pub example_pt: String,
    pub rank_score: f64,
}

/// Weak word summary for Today / MCP `get_weak_words`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WeakWordItem {
    pub lexicon_entry_id: String,
    pub lemma: String,
    pub pt_br_gloss: String,
    pub lapses: i64,
    pub difficulty: f64,
    pub retrievability: f64,
}

/// Compact due card item for MCP `get_due_queue`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DueQueueCard {
    pub card_id: String,
    pub lexicon_entry_id: String,
    pub lemma: String,
    pub pt_br_gloss: String,
    pub domain: String,
    pub state: String,
    pub due_at: String,
    pub stability: f64,
    pub difficulty: f64,
}

/// Create a custom study session containing explicit card IDs.
pub fn create_custom_session(
    db: &Database,
    profile_id: &str,
    focus: &str,
    card_ids: &[String],
) -> Result<String> {
    let id = new_id("csess");
    let now = now_iso();
    let card_ids_json = serde_json::to_string(card_ids)?;
    db.with_tx(|tx| {
        tx.execute(
            "INSERT INTO custom_sessions (id, profile_id, focus, card_ids_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![id, profile_id, focus, card_ids_json, now],
        )?;
        Ok(())
    })?;
    Ok(id)
}

/// Fetch the next study items for a profile, materializing new cards up to `daily_new_limit`
/// when needed, avoiding immediate sentence repetition, and attaching distractors + FSRS previews.
pub fn get_study_next(db: &Database, req: &StudyNextRequest) -> Result<StudyQueueResponse> {
    let limit = req.limit.clamp(1, 50);
    let now_dt = Utc::now();
    let now = now_dt.format("%Y-%m-%dT%H:%M:%SZ").to_string();
    let today_prefix = now_dt.format("%Y-%m-%d").to_string();

    db.with_tx(|tx| {
        let (daily_new_limit, desired_retention): (i64, f64) = tx
            .query_row(
                "SELECT daily_new_limit, desired_retention FROM profiles WHERE id = ?1",
                [&req.profile_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?
            .ok_or_else(|| StorageError::NotFound(format!("Profile {} not found", req.profile_id)))?;

        // Custom session mode: load explicit card IDs from `custom_sessions`.
        if req.mode == StudyMode::Custom {
            let session_id = req.custom_session_id.as_deref().ok_or_else(|| {
                StorageError::Validation("custom_session_id is required for custom mode".to_string())
            })?;
            let card_ids_json: String = tx
                .query_row(
                    "SELECT card_ids_json FROM custom_sessions WHERE id = ?1 AND profile_id = ?2",
                    params![session_id, req.profile_id],
                    |r| r.get(0),
                )
                .optional()?
                .ok_or_else(|| {
                    StorageError::NotFound(format!("Custom session {session_id} not found"))
                })?;
            let card_ids: Vec<String> = serde_json::from_str(&card_ids_json).unwrap_or_default();
            let mut items = Vec::new();
            for cid in card_ids.iter().take(limit) {
                if let Some(item) = load_queue_item(
                    tx,
                    cid,
                    req.mode,
                    req.last_sentence_id.as_deref(),
                    desired_retention,
                    now_dt,
                )? {
                    items.push(item);
                }
            }
            return Ok(StudyQueueResponse {
                queue_remaining: card_ids.len() as i64,
                items,
            });
        }

        // Materialize new cards if mode allows new items and we have fewer due cards than limit.
        let allows_new = matches!(
            req.mode,
            StudyMode::Auto
                | StudyMode::Practice
                | StudyMode::Listening
                | StudyMode::All
                | StudyMode::New
                | StudyMode::Mission
        );

        if allows_new {
            let existing_due: i64 = tx.query_row(
                "SELECT COUNT(*) FROM fsrs_cards
                 WHERE profile_id = ?1 AND suspended = 0 AND due_at <= ?2",
                params![req.profile_id, now],
                |r| r.get(0),
            )?;
            let created_today: i64 = tx.query_row(
                "SELECT COUNT(*) FROM fsrs_cards
                 WHERE profile_id = ?1 AND created_at LIKE ?2",
                params![req.profile_id, format!("{today_prefix}%")],
                |r| r.get(0),
            )?;
            let remaining_new_quota = (daily_new_limit - created_today).max(0) as usize;
            let needed = limit.saturating_sub(existing_due as usize).min(remaining_new_quota);

            if needed > 0 {
                let mission_lemmas: Vec<String> = if req.mode == StudyMode::Mission {
                    if let Some(ref mid) = req.mission_id {
                        tx.query_row(
                            "SELECT target_lemmas_json FROM missions WHERE id = ?1",
                            [mid],
                            |r| r.get::<_, String>(0),
                        )
                        .optional()?
                        .and_then(|j| serde_json::from_str::<Vec<String>>(&j).ok())
                        .unwrap_or_default()
                    } else {
                        Vec::new()
                    }
                } else {
                    Vec::new()
                };

                let mut candidate_lex_ids: Vec<String> = Vec::new();
                if !mission_lemmas.is_empty() {
                    let mut stmt = tx.prepare(
                        "SELECT l.id FROM lexicon_entries l
                         WHERE l.lemma = ?1
                           AND NOT EXISTS (
                               SELECT 1 FROM fsrs_cards c
                               WHERE c.profile_id = ?2 AND c.lexicon_entry_id = l.id
                           )
                         LIMIT 1",
                    )?;
                    for lemma in &mission_lemmas {
                        if candidate_lex_ids.len() >= needed {
                            break;
                        }
                        if let Some(id) = stmt
                            .query_row(params![lemma.to_ascii_lowercase(), req.profile_id], |r| {
                                r.get::<_, String>(0)
                            })
                            .optional()?
                        {
                            candidate_lex_ids.push(id);
                        }
                    }
                }

                if candidate_lex_ids.len() < needed {
                    let rem = (needed - candidate_lex_ids.len()) as i64;
                    let mut stmt = tx.prepare(
                        "SELECT l.id FROM lexicon_entries l
                         WHERE NOT EXISTS (
                             SELECT 1 FROM fsrs_cards c
                             WHERE c.profile_id = ?1 AND c.lexicon_entry_id = l.id
                         )
                         ORDER BY COALESCE(l.frequency_rank, 999999) ASC, l.id ASC
                         LIMIT ?2",
                    )?;
                    let rows = stmt.query_map(params![req.profile_id, rem], |r| r.get::<_, String>(0))?;
                    for row in rows {
                        let id = row?;
                        if !candidate_lex_ids.contains(&id) {
                            candidate_lex_ids.push(id);
                        }
                    }
                }

                let default_card_type = match req.mode {
                    StudyMode::Listening => "listening",
                    _ => "cloze",
                };
                for lex_id in candidate_lex_ids {
                    let sent_id: Option<String> = tx
                        .query_row(
                            "SELECT id FROM sentences WHERE lexicon_entry_id = ?1 ORDER BY id ASC LIMIT 1",
                            [&lex_id],
                            |r| r.get(0),
                        )
                        .optional()?;
                    let card_id = new_id("card");
                    tx.execute(
                        "INSERT INTO fsrs_cards
                         (id, profile_id, lexicon_entry_id, sentence_id, card_type, state,
                          stability, difficulty, elapsed_days, scheduled_days, reps, lapses,
                          last_review_at, due_at, suspended, created_at, updated_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, 'new', 0.0, 5.0, 0.0, 0.0, 0, 0,
                                 NULL, ?6, 0, ?6, ?6)",
                        params![card_id, req.profile_id, lex_id, sent_id, default_card_type, now],
                    )?;
                }
            }
        }

        // Select due card IDs according to mode filter.
        let state_clause = match req.mode {
            StudyMode::Review => "AND state != 'new'",
            StudyMode::New => "AND state = 'new'",
            _ => "",
        };

        let count_sql = format!(
            "SELECT COUNT(*) FROM fsrs_cards
             WHERE profile_id = ?1 AND suspended = 0 AND due_at <= ?2 {state_clause}"
        );
        let queue_remaining: i64 =
            tx.query_row(&count_sql, params![req.profile_id, now], |r| r.get(0))?;

        let select_sql = format!(
            "SELECT id FROM fsrs_cards
             WHERE profile_id = ?1 AND suspended = 0 AND due_at <= ?2 {state_clause}
             ORDER BY
               CASE WHEN ?3 IS NOT NULL AND sentence_id = ?3 THEN 1 ELSE 0 END ASC,
               CASE state WHEN 'relearning' THEN 0 WHEN 'learning' THEN 1 WHEN 'review' THEN 2 ELSE 3 END ASC,
               due_at ASC
             LIMIT ?4"
        );
        let mut stmt = tx.prepare(&select_sql)?;
        let card_ids: Vec<String> = stmt
            .query_map(
                params![req.profile_id, now, req.last_sentence_id, limit as i64],
                |r| r.get(0),
            )?
            .collect::<rusqlite::Result<Vec<_>>>()?;

        let mut items = Vec::with_capacity(card_ids.len());
        for cid in &card_ids {
            if let Some(item) = load_queue_item(
                tx,
                cid,
                req.mode,
                req.last_sentence_id.as_deref(),
                desired_retention,
                now_dt,
            )? {
                items.push(item);
            }
        }

        Ok(StudyQueueResponse {
            queue_remaining,
            items,
        })
    })
}

/// Atomically grade an answer, update `fsrs_cards` (FSRS-6), insert `review_logs`,
/// append `learning_events` (`pedagogy-event-v3`), and update `skill_edges`.
pub fn submit_answer(db: &Database, req: &SubmitAnswerRequest) -> Result<SubmitAnswerResult> {
    if let Some(r) = req.rating {
        if !(1..=4).contains(&r) {
            return Err(StorageError::Validation(format!(
                "Invalid FSRS rating {r}; expected 1..=4"
            )));
        }
    }

    let now_dt = Utc::now();
    let now = now_dt.format("%Y-%m-%dT%H:%M:%SZ").to_string();

    db.with_tx(|tx| {
        let desired_retention: f64 = tx
            .query_row(
                "SELECT desired_retention FROM profiles WHERE id = ?1",
                [&req.profile_id],
                |r| r.get(0),
            )
            .optional()?
            .ok_or_else(|| StorageError::NotFound(format!("Profile {} not found", req.profile_id)))?;

        // Load card + lexicon + sentence.
        let card = tx
            .query_row(
                "SELECT c.id, c.lexicon_entry_id, c.sentence_id, c.state, c.stability,
                        c.difficulty, c.reps, c.lapses, c.last_review_at,
                        l.lemma, l.domain, l.pos,
                        COALESCE(s.cloze_target, l.lemma)
                 FROM fsrs_cards c
                 JOIN lexicon_entries l ON l.id = c.lexicon_entry_id
                 LEFT JOIN sentences s ON s.id = c.sentence_id
                 WHERE c.id = ?1 AND c.profile_id = ?2",
                params![req.card_id, req.profile_id],
                |r| {
                    Ok(CardSnapshot {
                        id: r.get(0)?,
                        lexicon_entry_id: r.get(1)?,
                        _sentence_id: r.get(2)?,
                        state: r.get(3)?,
                        stability: r.get(4)?,
                        difficulty: r.get(5)?,
                        reps: r.get(6)?,
                        lapses: r.get(7)?,
                        last_review_at: r.get(8)?,
                        lemma: r.get(9)?,
                        domain: r.get(10)?,
                        pos: r.get(11)?,
                        expected_text: r.get(12)?,
                    })
                },
            )
            .optional()?
            .ok_or_else(|| StorageError::NotFound(format!("Card {} not found", req.card_id)))?;

        // Grade response_text via wb-core deterministic evaluator.
        let (score, accepted, feedback, suggested_rating) = match req.response_text.as_deref() {
            Some(resp) => {
                let eval = evaluate_answer(&EvaluationInput {
                    expected: card.expected_text.clone(),
                    response: resp.to_string(),
                    full_sentence_en: None,
                    pt_br_gloss: None,
                    attempt_number: req.attempts.max(1) as u32,
                    support_used: req.hints_used > 0,
                    latency_ms: req.latency_ms.max(0) as u64,
                });
                (
                    eval.score,
                    eval.accepted,
                    eval.feedback,
                    eval.suggested_rating.as_u8() as i64,
                )
            }
            None => (1.0, true, "Self-rated recall.".to_string(), 3),
        };

        let applied_rating = req.rating.unwrap_or(suggested_rating);
        let rating_enum = Rating::from_u8(applied_rating as u8).map_err(|e| {
            StorageError::Validation(e.to_string())
        })?;
        let scheduler = make_scheduler(desired_retention);
        let fsrs_card = build_fsrs_card_state(
            &card.state,
            card.stability,
            card.difficulty,
            card.reps,
            card.lapses,
            card.last_review_at.as_deref(),
            now_dt,
        );
        let outcome = scheduler.review(&fsrs_card, rating_enum, now_dt);
        let due_at = outcome.card.due_at.format("%Y-%m-%dT%H:%M:%SZ").to_string();
        let next_state = outcome.card.state.as_str();

        // 1. Update fsrs_cards.
        tx.execute(
            "UPDATE fsrs_cards
             SET state = ?1, stability = ?2, difficulty = ?3, elapsed_days = ?4,
                 scheduled_days = ?5, reps = ?6, lapses = ?7, last_review_at = ?8,
                 due_at = ?9, updated_at = ?8
             WHERE id = ?10",
            params![
                next_state,
                outcome.stability_after,
                outcome.difficulty_after,
                outcome.card.elapsed_days,
                outcome.scheduled_days,
                outcome.card.reps as i64,
                outcome.card.lapses as i64,
                now,
                due_at,
                card.id,
            ],
        )?;

        // 2. Insert review_logs.
        let review_log_id = new_id("rev");
        tx.execute(
            "INSERT INTO review_logs
             (id, profile_id, card_id, rating, mode, response_text, expected_text, score,
              latency_ms, stability_before, stability_after, difficulty_before,
              difficulty_after, scheduled_days, reviewed_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            params![
                review_log_id,
                req.profile_id,
                card.id,
                applied_rating,
                req.mode,
                req.response_text,
                card.expected_text,
                score,
                req.latency_ms.max(0),
                outcome.stability_before,
                outcome.stability_after,
                outcome.difficulty_before,
                outcome.difficulty_after,
                outcome.scheduled_days,
                now,
            ],
        )?;

        // 3. Append learning_events (`pedagogy-event-v3`).
        let learning_event_id = new_id("evt");
        let skill_code = infer_competency_code(&card.pos, &req.mode);
        let observed_recall = if applied_rating >= 2 { 1 } else { 0 };
        let payload_json = serde_json::json!({
            "review_log_id": review_log_id,
            "domain": card.domain,
            "lemma": card.lemma,
            "accepted": accepted,
            "next_state": next_state,
            "scheduled_days": outcome.scheduled_days,
        })
        .to_string();

        tx.execute(
            "INSERT INTO learning_events
             (id, schema_version, profile_id, card_id, lexicon_entry_id, skill_code,
              event_type, mode, rating, score, predicted_retrievability, observed_recall,
              hints_used, attempts, latency_ms, payload_json, created_at)
             VALUES (?1, 'pedagogy-event-v3', ?2, ?3, ?4, ?5, 'review_submitted', ?6,
                     ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            params![
                learning_event_id,
                req.profile_id,
                card.id,
                card.lexicon_entry_id,
                skill_code,
                req.mode,
                applied_rating,
                score,
                outcome.retrievability_before,
                observed_recall,
                req.hints_used.max(0),
                req.attempts.max(1),
                req.latency_ms.max(0),
                payload_json,
                now,
            ],
        )?;

        // 4. Upsert skill_edges (domain + competency).
        let is_error = applied_rating == 1;
        upsert_skill_edge(tx, &req.profile_id, &card.domain, "domain", score, is_error, &now)?;
        let comp_category = if skill_code.contains("grammar") {
            "grammar"
        } else if skill_code.contains("speaking") {
            "speech"
        } else {
            "lexicon"
        };
        upsert_skill_edge(
            tx,
            &req.profile_id,
            skill_code,
            comp_category,
            score,
            is_error,
            &now,
        )?;

        Ok(SubmitAnswerResult {
            card_id: card.id,
            review_log_id,
            learning_event_id,
            accepted,
            score,
            feedback,
            expected_text: card.expected_text,
            applied_rating,
            next_state: next_state.to_string(),
            stability: round4(outcome.stability_after),
            difficulty: round4(outcome.difficulty_after),
            scheduled_days: round4(outcome.scheduled_days),
            due_at,
        })
    })
}

/// Fast FTS5 search over `lexicon_fts` joined with `lexicon_entries` (`<1ms` on local corpus).
pub fn search_lexicon_fts(
    db: &Database,
    query: &str,
    cefr_level: Option<&str>,
    domain: Option<&str>,
    limit: usize,
) -> Result<Vec<LexiconSearchHit>> {
    let fts_query = build_safe_fts_query(query);
    if fts_query.is_empty() {
        return Ok(Vec::new());
    }
    let capped = limit.clamp(1, 50) as i64;

    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT l.id, l.lemma, l.display_text, l.pos, l.cefr_level,
                    l.frequency_rank, l.ngsl_band, l.pt_br_gloss, l.definition_en,
                    l.domain, l.example_en, l.example_pt, bm25(lexicon_fts) AS rank_score
             FROM lexicon_fts
             JOIN lexicon_entries l ON l.rowid = lexicon_fts.rowid
             WHERE lexicon_fts MATCH ?1
               AND (?2 IS NULL OR l.cefr_level = ?2)
               AND (?3 IS NULL OR l.domain = ?3)
             ORDER BY rank_score ASC
             LIMIT ?4",
        )?;
        let rows = stmt.query_map(params![fts_query, cefr_level, domain, capped], |r| {
            Ok(LexiconSearchHit {
                id: r.get(0)?,
                lemma: r.get(1)?,
                display_text: r.get(2)?,
                pos: r.get(3)?,
                cefr_level: r.get(4)?,
                frequency_rank: r.get(5)?,
                ngsl_band: r.get(6)?,
                pt_br_gloss: r.get(7)?,
                definition_en: r.get(8)?,
                domain: r.get(9)?,
                example_en: r.get(10)?,
                example_pt: r.get(11)?,
                rank_score: r.get(12)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    })
}

/// Return weak words ordered by highest lapses and difficulty / lowest stability.
pub fn get_weak_words(db: &Database, profile_id: &str, limit: usize) -> Result<Vec<WeakWordItem>> {
    let capped = limit.clamp(1, 50) as i64;
    let now_dt = Utc::now();
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT c.lexicon_entry_id, l.lemma, l.pt_br_gloss, c.lapses, c.difficulty,
                    c.stability, c.last_review_at
             FROM fsrs_cards c
             JOIN lexicon_entries l ON l.id = c.lexicon_entry_id
             WHERE c.profile_id = ?1 AND c.suspended = 0 AND c.reps > 0
             ORDER BY c.lapses DESC, c.difficulty DESC, c.stability ASC
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![profile_id, capped], |r| {
            let stability: f64 = r.get(5)?;
            let last_review_at: Option<String> = r.get(6)?;
            let elapsed = compute_elapsed_days(last_review_at.as_deref(), now_dt);
            let retrievability = round4(fsrs_retrievability(stability, elapsed));
            Ok(WeakWordItem {
                lexicon_entry_id: r.get(0)?,
                lemma: r.get(1)?,
                pt_br_gloss: r.get(2)?,
                lapses: r.get(3)?,
                difficulty: round4(r.get(4)?),
                retrievability,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    })
}

/// Return due FSRS cards ordered by due time (for MCP `get_due_queue`).
pub fn get_due_queue(
    db: &Database,
    profile_id: &str,
    domain: Option<&str>,
    limit: usize,
) -> Result<Vec<DueQueueCard>> {
    let capped = limit.clamp(1, 50) as i64;
    let now = now_iso();
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT c.id, c.lexicon_entry_id, l.lemma, l.pt_br_gloss, l.domain,
                    c.state, c.due_at, c.stability, c.difficulty
             FROM fsrs_cards c
             JOIN lexicon_entries l ON l.id = c.lexicon_entry_id
             WHERE c.profile_id = ?1 AND c.suspended = 0 AND c.due_at <= ?2
               AND (?3 IS NULL OR l.domain = ?3)
             ORDER BY c.due_at ASC
             LIMIT ?4",
        )?;
        let rows = stmt.query_map(params![profile_id, now, domain, capped], |r| {
            Ok(DueQueueCard {
                card_id: r.get(0)?,
                lexicon_entry_id: r.get(1)?,
                lemma: r.get(2)?,
                pt_br_gloss: r.get(3)?,
                domain: r.get(4)?,
                state: r.get(5)?,
                due_at: r.get(6)?,
                stability: r.get(7)?,
                difficulty: r.get(8)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    })
}

// =============================================================================
// Internal helpers
// =============================================================================

struct CardSnapshot {
    id: String,
    lexicon_entry_id: String,
    _sentence_id: Option<String>,
    state: String,
    stability: f64,
    difficulty: f64,
    reps: i64,
    lapses: i64,
    last_review_at: Option<String>,
    lemma: String,
    domain: String,
    pos: String,
    expected_text: String,
}

fn load_queue_item(
    tx: &rusqlite::Transaction<'_>,
    card_id: &str,
    mode: StudyMode,
    last_sentence_id: Option<&str>,
    desired_retention: f64,
    now_dt: DateTime<Utc>,
) -> Result<Option<StudyQueueItem>> {
    let row = tx
        .query_row(
            "SELECT c.id, c.lexicon_entry_id, c.sentence_id, c.card_type, c.state,
                    c.due_at, c.stability, c.difficulty, c.reps, c.lapses, c.last_review_at,
                    l.lemma, l.display_text, l.ipa, l.cefr_level, l.domain, l.pt_br_gloss,
                    l.definition_en, l.pos, l.example_en, l.example_pt
             FROM fsrs_cards c
             JOIN lexicon_entries l ON l.id = c.lexicon_entry_id
             WHERE c.id = ?1",
            [card_id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<String>>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, f64>(6)?,
                    r.get::<_, f64>(7)?,
                    r.get::<_, i64>(8)?,
                    r.get::<_, i64>(9)?,
                    r.get::<_, Option<String>>(10)?,
                    r.get::<_, String>(11)?,
                    r.get::<_, String>(12)?,
                    r.get::<_, Option<String>>(13)?,
                    r.get::<_, String>(14)?,
                    r.get::<_, String>(15)?,
                    r.get::<_, String>(16)?,
                    r.get::<_, String>(17)?,
                    r.get::<_, String>(18)?,
                    r.get::<_, String>(19)?,
                    r.get::<_, String>(20)?,
                ))
            },
        )
        .optional()?;

    let Some((
        id,
        lexicon_entry_id,
        preferred_sentence_id,
        card_type,
        state,
        due_at,
        stability,
        difficulty,
        reps,
        lapses,
        last_review_at,
        lemma,
        display_text,
        ipa,
        cefr_level,
        domain,
        pt_br_gloss,
        definition_en,
        pos,
        example_en,
        example_pt,
    )) = row
    else {
        return Ok(None);
    };

    // Anti-repetition: pick a sentence for this lexicon_entry_id avoiding `last_sentence_id`.
    let sentence: Option<(String, String, String, String)> = tx
        .query_row(
            "SELECT id, text_en, text_pt, cloze_target
             FROM sentences
             WHERE lexicon_entry_id = ?1
             ORDER BY
               CASE WHEN ?2 IS NOT NULL AND id = ?2 THEN 1 ELSE 0 END ASC,
               CASE WHEN ?3 IS NOT NULL AND id = ?3 THEN 0 ELSE 1 END ASC,
               id ASC
             LIMIT 1",
            params![lexicon_entry_id, last_sentence_id, preferred_sentence_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?;

    let (sentence_id, full_sentence_en, translation_pt, cloze_target) = sentence.unwrap_or_else(
        || {
            (
                preferred_sentence_id.unwrap_or_else(|| format!("fallback-{lexicon_entry_id}")),
                example_en,
                example_pt,
                display_text.clone(),
            )
        },
    );

    let prompt_en = make_cloze_prompt(&full_sentence_en, &cloze_target);
    let scheduler = make_scheduler(desired_retention);
    let fsrs_card = build_fsrs_card_state(
        &state,
        stability,
        difficulty,
        reps,
        lapses,
        last_review_at.as_deref(),
        now_dt,
    );
    let raw_previews = scheduler.preview_intervals(&fsrs_card, now_dt);
    let interval_previews = IntervalPreviews {
        again_days: round4(raw_previews.again_days),
        hard_days: round4(raw_previews.hard_days),
        good_days: round4(raw_previews.good_days),
        easy_days: round4(raw_previews.easy_days),
    };

    // Distractors: 3 other lexicon entries preferring same POS & CEFR level.
    let mut dist_stmt = tx.prepare(
        "SELECT id, lemma, display_text, pt_br_gloss
         FROM lexicon_entries
         WHERE id != ?1 AND lemma != ?2
         ORDER BY
           CASE WHEN pos = ?3 THEN 0 ELSE 1 END ASC,
           CASE WHEN cefr_level = ?4 THEN 0 ELSE 1 END ASC,
           id ASC
         LIMIT 3",
    )?;
    let distractors = dist_stmt
        .query_map(params![lexicon_entry_id, lemma, pos, cefr_level], |r| {
            Ok(DistractorOption {
                lexicon_entry_id: r.get(0)?,
                lemma: r.get(1)?,
                display_text: r.get(2)?,
                pt_br_gloss: r.get(3)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    let effective_card_type = if mode == StudyMode::Listening {
        "listening".to_string()
    } else {
        card_type
    };

    Ok(Some(StudyQueueItem {
        card_id: id,
        lexicon_entry_id,
        sentence_id,
        card_type: effective_card_type,
        state,
        lemma,
        display_text,
        ipa,
        cefr_level,
        domain,
        pt_br_gloss,
        definition_en,
        prompt_en,
        full_sentence_en,
        translation_pt,
        cloze_target,
        due_at,
        stability: round4(stability),
        difficulty: round4(difficulty),
        reps,
        lapses,
        interval_previews,
        distractors,
    }))
}

fn upsert_skill_edge(
    tx: &rusqlite::Transaction<'_>,
    profile_id: &str,
    skill_key: &str,
    category: &str,
    score: f64,
    is_error: bool,
    now: &str,
) -> Result<()> {
    let existing: Option<(String, f64, i64, i64)> = tx
        .query_row(
            "SELECT id, mastery_score, exposure_count, error_count
             FROM skill_edges
             WHERE profile_id = ?1 AND skill_key = ?2 AND category = ?3",
            params![profile_id, skill_key, category],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?;

    match existing {
        Some((id, prev_mastery, prev_exp, prev_err)) => {
            let new_exp = prev_exp + 1;
            let new_err = prev_err + if is_error { 1 } else { 0 };
            // Smooth exponential moving average blended with bounded score.
            let alpha = 0.25;
            let new_mastery = ((1.0 - alpha) * prev_mastery + alpha * score.clamp(0.0, 1.0))
                .clamp(0.0, 1.0);
            tx.execute(
                "UPDATE skill_edges
                 SET mastery_score = ?1, exposure_count = ?2, error_count = ?3,
                     last_practiced_at = ?4, updated_at = ?4
                 WHERE id = ?5",
                params![round4(new_mastery), new_exp, new_err, now, id],
            )?;
        }
        None => {
            let id = new_id("skill");
            let err = if is_error { 1 } else { 0 };
            tx.execute(
                "INSERT INTO skill_edges
                 (id, profile_id, skill_key, category, mastery_score, exposure_count,
                  error_count, last_practiced_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?7, ?7)",
                params![
                    id,
                    profile_id,
                    skill_key,
                    category,
                    round4(score.clamp(0.0, 1.0)),
                    err,
                    now
                ],
            )?;
        }
    }
    Ok(())
}

fn build_safe_fts_query(raw: &str) -> String {
    let tokens: Vec<String> = raw
        .split(|c: char| !c.is_alphanumeric() && c != '\'')
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(|t| format!("\"{}\"*", t.replace('"', "")))
        .collect();
    tokens.join(" AND ")
}

fn make_cloze_prompt(sentence: &str, target: &str) -> String {
    if target.is_empty() {
        return sentence.to_string();
    }
    let lower_sent = sentence.to_ascii_lowercase();
    let lower_target = target.to_ascii_lowercase();
    if let Some(pos) = lower_sent.find(&lower_target) {
        let mut out = String::with_capacity(sentence.len() + 5);
        out.push_str(&sentence[..pos]);
        out.push_str("_____");
        out.push_str(&sentence[pos + target.len()..]);
        out
    } else {
        format!("{sentence} [_____]")
    }
}

fn compute_elapsed_days(last_review_at: Option<&str>, now: DateTime<Utc>) -> f64 {
    let Some(ts) = last_review_at else {
        return 0.0;
    };
    let Ok(parsed) = DateTime::parse_from_rfc3339(ts) else {
        return 0.0;
    };
    let secs = (now.timestamp() - parsed.timestamp()).max(0) as f64;
    secs / 86_400.0
}

fn infer_competency_code(pos: &str, mode: &str) -> &'static str {
    if mode == "listening" {
        return "en.listening.everyday_main_idea";
    }
    if mode == "speaking" {
        return "en.speaking.read_aloud_intelligibility";
    }
    match pos.to_ascii_lowercase().as_str() {
        "article" => "en.grammar.articles",
        "preposition" => "en.grammar.prepositions",
        "verb" => "en.grammar.present_simple",
        _ => "en.lexical.high_frequency",
    }
}

fn make_scheduler(desired_retention: f64) -> FsrsScheduler {
    let cfg = FsrsConfig {
        desired_retention: desired_retention.clamp(0.70, 0.98),
        ..FsrsConfig::default()
    };
    FsrsScheduler::new(cfg).unwrap_or_default()
}

fn build_fsrs_card_state(
    state: &str,
    stability: f64,
    difficulty: f64,
    reps: i64,
    lapses: i64,
    last_review_at: Option<&str>,
    now: DateTime<Utc>,
) -> FsrsCardState {
    let parsed_state = state.parse::<CardState>().unwrap_or(CardState::New);
    let parsed_last = last_review_at
        .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
        .map(|dt| dt.with_timezone(&Utc));
    let step = match parsed_state {
        CardState::New | CardState::Learning | CardState::Relearning => Some(0),
        CardState::Review => None,
    };
    FsrsCardState {
        state: parsed_state,
        stability,
        difficulty,
        elapsed_days: compute_elapsed_days(last_review_at, now),
        scheduled_days: 0.0,
        reps: reps.max(0) as u32,
        lapses: lapses.max(0) as u32,
        step,
        last_review_at: parsed_last,
        due_at: now,
    }
}

/// FSRS-6 retrievability delegated to `wb-core`.
pub fn fsrs_retrievability(stability: f64, elapsed_days: f64) -> f64 {
    FsrsScheduler::default().retrievability(stability, elapsed_days)
}

fn round4(v: f64) -> f64 {
    (v * 10_000.0).round() / 10_000.0
}
