//! Adaptive IRT (2PL Birdbrain-style) Placement persistence & FSRS frontier seeding.

use chrono::{Duration, Utc};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use wb_core::placement::{
    PlacementBank, PlacementProbe, PlacementState, PlacementSummary, DEFAULT_PLACEMENT_LENGTH,
};

use crate::db::{new_id, now_iso, Database};
use crate::error::{Result, StorageError};

/// SE stopping threshold for early adaptive placement convergence.
pub const PLACEMENT_SE_THRESHOLD: f64 = 0.35;

/// Response returned when starting a new adaptive IRT placement session.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StartPlacementResponse {
    pub session_id: String,
    pub probe: PlacementProbe,
    pub question_number: usize,
    pub total_questions: usize,
    pub theta: f64,
    pub se: f64,
    pub estimated_cefr: String,
}

/// Request payload for answering a placement probe.
#[derive(Debug, Clone, Deserialize)]
pub struct AnswerPlacementRequest {
    pub session_id: String,
    pub profile_id: String,
    pub probe_id: String,
    pub selected_option: String,
}

/// Response returned after grading a placement probe.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnswerPlacementResponse {
    pub session_id: String,
    pub correct: bool,
    pub correct_option: String,
    pub explanation_pt: String,
    pub theta: f64,
    pub se: f64,
    pub question_number: usize,
    pub total_questions: usize,
    pub completed: bool,
    pub next_probe: Option<PlacementProbe>,
    pub summary: Option<PlacementSummary>,
}

/// Create a new `placement_sessions` row and return the first maximum-information `PlacementProbe`.
pub fn start_placement(db: &Database, profile_id: &str) -> Result<StartPlacementResponse> {
    let bank = PlacementBank::default_bank();
    let state = PlacementState::new();
    let first_probe = state
        .next_probe(&bank)
        .cloned()
        .ok_or_else(|| StorageError::Validation("Placement bank is empty".to_string()))?;

    let session_id = new_id("place");
    let now = now_iso();
    let state_json = serde_json::to_string(&state)?;

    db.with_tx(|tx| {
        let profile_exists: bool = tx
            .query_row(
                "SELECT 1 FROM profiles WHERE id = ?1",
                [profile_id],
                |_| Ok(true),
            )
            .optional()?
            .unwrap_or(false);
        if !profile_exists {
            return Err(StorageError::NotFound(format!(
                "Profile {profile_id} not found"
            )));
        }

        tx.execute(
            "INSERT INTO placement_sessions
             (id, profile_id, state_json, estimated_cefr, recommended_rank_floor,
              words_marked_familiar, completed, created_at, completed_at)
             VALUES (?1, ?2, ?3, NULL, NULL, 0, 0, ?4, NULL)",
            params![session_id, profile_id, state_json, now],
        )?;
        Ok(())
    })?;

    Ok(StartPlacementResponse {
        session_id,
        probe: first_probe,
        question_number: 1,
        total_questions: DEFAULT_PLACEMENT_LENGTH,
        theta: round4(state.theta),
        se: round4(state.se),
        estimated_cefr: state.summarize_placement().estimated_cefr,
    })
}

/// Grade a placement answer, update IRT `theta`/`se`, and either return the next probe or
/// finalize the session (updating profile CEFR level and seeding the FSRS $i+1$ frontier).
pub fn answer_placement(
    db: &Database,
    req: &AnswerPlacementRequest,
) -> Result<AnswerPlacementResponse> {
    let bank = PlacementBank::default_bank();
    let probe = bank
        .get_probe(&req.probe_id)
        .ok_or_else(|| StorageError::Validation(format!("Unknown probe_id {}", req.probe_id)))?;

    let now_dt = Utc::now();
    let now = now_dt.format("%Y-%m-%dT%H:%M:%SZ").to_string();
    let familiar_due = (now_dt + Duration::days(21))
        .format("%Y-%m-%dT%H:%M:%SZ")
        .to_string();

    db.with_tx(|tx| {
        let row: Option<(String, i64)> = tx
            .query_row(
                "SELECT state_json, completed
                 FROM placement_sessions
                 WHERE id = ?1 AND profile_id = ?2",
                params![req.session_id, req.profile_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;

        let Some((state_json, completed_flag)) = row else {
            return Err(StorageError::NotFound(format!(
                "Placement session {} not found",
                req.session_id
            )));
        };

        let mut state: PlacementState = serde_json::from_str(&state_json)?;
        if completed_flag != 0 {
            let mut summary = state.summarize_placement();
            let stored_familiar: i64 = tx.query_row(
                "SELECT words_marked_familiar FROM placement_sessions WHERE id = ?1",
                [&req.session_id],
                |r| r.get(0),
            )?;
            summary.words_marked_familiar = stored_familiar.max(0) as u32;
            return Ok(AnswerPlacementResponse {
                session_id: req.session_id.clone(),
                correct: false,
                correct_option: probe.correct_option.clone(),
                explanation_pt: probe.explanation_pt.clone(),
                theta: round4(state.theta),
                se: round4(state.se),
                question_number: state.answers.len(),
                total_questions: DEFAULT_PLACEMENT_LENGTH,
                completed: true,
                next_probe: None,
                summary: Some(summary),
            });
        }

        let record = state
            .record_answer(&bank, &req.probe_id, &req.selected_option)
            .ok_or_else(|| {
                StorageError::Validation(format!("Failed to record probe {}", req.probe_id))
            })?;

        let reached_precision = state.answers.len() >= 4 && state.se < PLACEMENT_SE_THRESHOLD;
        let next_probe_opt = if state.is_complete() || reached_precision {
            None
        } else {
            state.next_probe(&bank).cloned()
        };
        let is_completed = next_probe_opt.is_none();

        let new_state_json = serde_json::to_string(&state)?;

        if is_completed {
            let mut summary = state.summarize_placement();
            let rank_floor = summary.recommended_rank_floor as i64;

            // Update profile CEFR target to match calibrated level.
            tx.execute(
                "UPDATE profiles SET cefr_target = ?1, updated_at = ?2 WHERE id = ?3",
                params![summary.estimated_cefr, now, req.profile_id],
            )?;

            // Seed FSRS frontier: mark lexicon_entries with frequency_rank <= recommended_rank_floor
            // as consolidated/familiar ONLY if the learner has not reviewed them yet.
            let words_marked = apply_familiar_frontier(
                tx,
                &req.profile_id,
                rank_floor,
                &now,
                &familiar_due,
            )?;
            summary.words_marked_familiar = words_marked as u32;

            tx.execute(
                "UPDATE placement_sessions
                 SET state_json = ?1,
                     estimated_cefr = ?2,
                     recommended_rank_floor = ?3,
                     words_marked_familiar = ?4,
                     completed = 1,
                     completed_at = ?5
                 WHERE id = ?6",
                params![
                    new_state_json,
                    summary.estimated_cefr,
                    rank_floor,
                    words_marked as i64,
                    now,
                    req.session_id,
                ],
            )?;

            Ok(AnswerPlacementResponse {
                session_id: req.session_id.clone(),
                correct: record.correct,
                correct_option: probe.correct_option.clone(),
                explanation_pt: probe.explanation_pt.clone(),
                theta: round4(state.theta),
                se: round4(state.se),
                question_number: state.answers.len(),
                total_questions: DEFAULT_PLACEMENT_LENGTH,
                completed: true,
                next_probe: None,
                summary: Some(summary),
            })
        } else {
            tx.execute(
                "UPDATE placement_sessions
                 SET state_json = ?1,
                     estimated_cefr = ?2
                 WHERE id = ?3",
                params![
                    new_state_json,
                    state.summarize_placement().estimated_cefr,
                    req.session_id,
                ],
            )?;

            Ok(AnswerPlacementResponse {
                session_id: req.session_id.clone(),
                correct: record.correct,
                correct_option: probe.correct_option.clone(),
                explanation_pt: probe.explanation_pt.clone(),
                theta: round4(state.theta),
                se: round4(state.se),
                question_number: state.answers.len() + 1,
                total_questions: DEFAULT_PLACEMENT_LENGTH,
                completed: false,
                next_probe: next_probe_opt,
                summary: None,
            })
        }
    })
}

/// Return the latest completed `PlacementSummary` for `profile_id`, if any.
pub fn get_latest_placement_summary(
    db: &Database,
    profile_id: &str,
) -> Result<Option<PlacementSummary>> {
    db.with_conn(|conn| {
        let row: Option<(String, i64)> = conn
            .query_row(
                "SELECT state_json, words_marked_familiar
                 FROM placement_sessions
                 WHERE profile_id = ?1 AND completed = 1
                 ORDER BY COALESCE(completed_at, created_at) DESC, created_at DESC
                 LIMIT 1",
                [profile_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;

        let Some((state_json, words_marked)) = row else {
            return Ok(None);
        };
        let state: PlacementState = serde_json::from_str(&state_json)?;
        let mut summary = state.summarize_placement();
        summary.words_marked_familiar = words_marked.max(0) as u32;
        Ok(Some(summary))
    })
}

/// Marks `lexicon_entries` with `frequency_rank <= rank_floor` as consolidated/familiar in
/// `fsrs_cards` (`state='review'`, `stability=21.0`, `difficulty=4.0`, `due_at = now + 21d`),
/// strictly skipping any card that the learner has already reviewed (`reps > 0` or `last_review_at IS NOT NULL`).
fn apply_familiar_frontier(
    tx: &rusqlite::Transaction<'_>,
    profile_id: &str,
    rank_floor: i64,
    now: &str,
    familiar_due: &str,
) -> Result<usize> {
    if rank_floor <= 1 {
        return Ok(0);
    }

    // 1. Update any existing unreviewed cards for entries within the rank floor.
    let updated = tx.execute(
        "UPDATE fsrs_cards
         SET state = 'review',
             stability = 21.0,
             difficulty = 4.0,
             scheduled_days = 21.0,
             due_at = ?1,
             updated_at = ?2
         WHERE profile_id = ?3
           AND reps = 0
           AND last_review_at IS NULL
           AND lexicon_entry_id IN (
               SELECT id FROM lexicon_entries
               WHERE frequency_rank IS NOT NULL AND frequency_rank <= ?4
           )",
        params![familiar_due, now, profile_id, rank_floor],
    )?;

    // 2. Insert consolidated cards for entries within the rank floor that have no card yet.
    let mut stmt = tx.prepare(
        "SELECT l.id,
                (SELECT s.id FROM sentences s WHERE s.lexicon_entry_id = l.id ORDER BY s.id ASC LIMIT 1)
         FROM lexicon_entries l
         WHERE l.frequency_rank IS NOT NULL
           AND l.frequency_rank <= ?1
           AND NOT EXISTS (
               SELECT 1 FROM fsrs_cards c
               WHERE c.profile_id = ?2 AND c.lexicon_entry_id = l.id
           )
         ORDER BY l.frequency_rank ASC",
    )?;
    let missing: Vec<(String, Option<String>)> = stmt
        .query_map(params![rank_floor, profile_id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    let mut inserted = 0usize;
    for (lex_id, sent_id) in missing {
        let card_id = new_id("card");
        tx.execute(
            "INSERT INTO fsrs_cards
             (id, profile_id, lexicon_entry_id, sentence_id, card_type, state,
              stability, difficulty, elapsed_days, scheduled_days, reps, lapses,
              last_review_at, due_at, suspended, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, 'cloze', 'review', 21.0, 4.0, 0.0, 21.0, 0, 0,
                     NULL, ?5, 0, ?6, ?6)",
            params![card_id, profile_id, lex_id, sent_id, familiar_due, now],
        )?;
        inserted += 1;
    }

    Ok(updated + inserted)
}

fn round4(v: f64) -> f64 {
    (v * 10_000.0).round() / 10_000.0
}
