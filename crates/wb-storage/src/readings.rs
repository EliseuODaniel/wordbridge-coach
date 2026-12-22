//! Readings CRUD, learner lemma familiarity lookup, and atomic sentence mining.

use std::collections::HashMap;

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::db::{new_id, now_iso, Database};
use crate::error::{Result, StorageError};

/// Full reading passage record (`readings` table).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Reading {
    pub id: String,
    pub profile_id: Option<String>,
    pub title: String,
    pub cefr_level: String,
    pub domain: String,
    pub body: String,
    pub glossary: HashMap<String, String>,
    pub word_count: i64,
    pub source: String,
    pub created_at: String,
    pub updated_at: String,
}

/// Compact reading summary for list views (`GET /api/v1/readings`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReadingSummary {
    pub id: String,
    pub title: String,
    pub cefr_level: String,
    pub domain: String,
    pub word_count: i64,
    pub source: String,
    pub known_ratio: f64,
    pub unknown_count: usize,
    pub created_at: String,
}

/// Input for importing/creating a custom reading (`POST /api/v1/readings`).
#[derive(Debug, Clone, Deserialize)]
pub struct CreateReadingInput {
    pub profile_id: Option<String>,
    pub title: String,
    #[serde(default = "default_cefr")]
    pub cefr_level: String,
    #[serde(default = "default_domain")]
    pub domain: String,
    pub body: String,
    #[serde(default)]
    pub glossary: HashMap<String, String>,
    #[serde(default = "default_source")]
    pub source: String,
}

fn default_cefr() -> String {
    "A2".to_string()
}
fn default_domain() -> String {
    "general".to_string()
}
fn default_source() -> String {
    "imported".to_string()
}

/// Learner familiarity status for a lemma encountered in a reading.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LearnerLemmaStatus {
    pub lemma: String,
    /// `"known" | "learning" | "unknown"`
    pub status: String,
    pub lexicon_entry_id: Option<String>,
    pub pt_br_gloss: Option<String>,
    pub cefr_level: Option<String>,
}

/// Input for atomic sentence mining (`POST /api/v1/readings/{id}/mine`).
#[derive(Debug, Clone, Deserialize)]
pub struct MineSentenceInput {
    pub profile_id: String,
    pub reading_id: Option<String>,
    pub sentence_text: String,
    pub target_lemma: String,
    pub pt_br_gloss: String,
    pub translation_pt: String,
}

/// Result of atomic sentence mining.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MineSentenceResult {
    pub reading_id: Option<String>,
    pub lexicon_entry_id: String,
    pub sentence_id: String,
    pub card_id: String,
    pub target_lemma: String,
}

/// List readings visible to a profile (global starter readings + profile-owned readings),
/// optionally filtered by CEFR level and/or domain, with computed `known_ratio` & `unknown_count`.
pub fn list_readings(
    db: &Database,
    profile_id: &str,
    cefr_level: Option<&str>,
    domain: Option<&str>,
) -> Result<Vec<ReadingSummary>> {
    let readings = db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, profile_id, title, cefr_level, domain, body, glossary_json,
                    word_count, source, created_at, updated_at
             FROM readings
             WHERE (profile_id IS NULL OR profile_id = ?1)
               AND (?2 IS NULL OR cefr_level = ?2)
               AND (?3 IS NULL OR domain = ?3)
             ORDER BY source DESC, cefr_level ASC, created_at DESC",
        )?;
        let rows = stmt.query_map(params![profile_id, cefr_level, domain], row_to_reading)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    })?;

    let mut summaries = Vec::with_capacity(readings.len());
    for reading in readings {
        let tokens = extract_unique_lemmas(&reading.body);
        let statuses = get_learner_lemma_statuses(db, profile_id, &tokens)?;
        let total = tokens.len();
        let unknown_count = tokens
            .iter()
            .filter(|lemma| {
                statuses
                    .get(lemma.as_str())
                    .map(|s| s.status == "unknown")
                    .unwrap_or(true)
            })
            .count();
        let known_ratio = if total == 0 {
            1.0
        } else {
            ((total - unknown_count) as f64 / total as f64 * 1000.0).round() / 1000.0
        };
        summaries.push(ReadingSummary {
            id: reading.id,
            title: reading.title,
            cefr_level: reading.cefr_level,
            domain: reading.domain,
            word_count: reading.word_count,
            source: reading.source,
            known_ratio,
            unknown_count,
            created_at: reading.created_at,
        });
    }
    Ok(summaries)
}

/// Fetch a single reading by ID.
pub fn get_reading(db: &Database, reading_id: &str) -> Result<Reading> {
    db.with_conn(|conn| {
        conn.query_row(
            "SELECT id, profile_id, title, cefr_level, domain, body, glossary_json,
                    word_count, source, created_at, updated_at
             FROM readings WHERE id = ?1",
            [reading_id],
            row_to_reading,
        )
        .optional()?
        .ok_or_else(|| StorageError::NotFound(format!("Reading {reading_id} not found")))
    })
}

/// Create a new reading passage.
pub fn create_reading(db: &Database, input: CreateReadingInput) -> Result<Reading> {
    let title = input.title.trim();
    let body = input.body.trim();
    if title.is_empty() || body.is_empty() {
        return Err(StorageError::Validation(
            "Reading title and body must not be empty".to_string(),
        ));
    }

    let id = new_id("read");
    let now = now_iso();
    let word_count = body.split_whitespace().count() as i64;
    let glossary_json = serde_json::to_string(&input.glossary)?;

    db.with_tx(|tx| {
        tx.execute(
            "INSERT INTO readings
             (id, profile_id, title, cefr_level, domain, body, glossary_json,
              word_count, source, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)",
            params![
                id,
                input.profile_id,
                title,
                input.cefr_level,
                input.domain,
                body,
                glossary_json,
                word_count,
                input.source,
                now,
            ],
        )?;
        Ok(())
    })?;

    get_reading(db, &id)
}

/// Delete a reading by ID.
pub fn delete_reading(db: &Database, reading_id: &str) -> Result<bool> {
    let rows = db.with_tx(|tx| Ok(tx.execute("DELETE FROM readings WHERE id = ?1", [reading_id])?))?;
    if rows == 0 {
        return Err(StorageError::NotFound(format!(
            "Reading {reading_id} not found"
        )));
    }
    Ok(true)
}

/// Batch lookup learner lemma familiarity (`known` | `learning` | `unknown`) + lexicon glosses.
pub fn get_learner_lemma_statuses(
    db: &Database,
    profile_id: &str,
    lemmas: &[String],
) -> Result<HashMap<String, LearnerLemmaStatus>> {
    db.with_conn(|conn| {
        let mut lex_stmt = conn.prepare(
            "SELECT id, pt_br_gloss, cefr_level, frequency_rank
             FROM lexicon_entries
             WHERE lemma = ?1
             LIMIT 1",
        )?;
        let mut card_stmt = conn.prepare(
            "SELECT c.state, c.stability, c.reps
             FROM fsrs_cards c
             JOIN lexicon_entries l ON l.id = c.lexicon_entry_id
             WHERE c.profile_id = ?1 AND l.lemma = ?2
             ORDER BY c.stability DESC
             LIMIT 1",
        )?;
        let mut rank_stmt = conn.prepare(
            "SELECT rank, pt_gloss_sample FROM frequency_ranks WHERE word = ?1 LIMIT 1",
        )?;

        let mut map = HashMap::with_capacity(lemmas.len());
        for raw in lemmas {
            let lemma = raw.trim().to_ascii_lowercase();
            if lemma.is_empty() || map.contains_key(&lemma) {
                continue;
            }
            let lex: Option<(String, String, String, Option<i64>)> = lex_stmt
                .query_row([&lemma], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
                .optional()?;

            let card: Option<(String, f64, i64)> = card_stmt
                .query_row(params![profile_id, &lemma], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?))
                })
                .optional()?;

            let rank_info: Option<(i64, Option<String>)> = rank_stmt
                .query_row([&lemma], |r| Ok((r.get(0)?, r.get(1)?)))
                .optional()?;

            let status = if let Some((state, stability, reps)) = card {
                if state == "review" && (stability >= 3.0 || reps >= 2) {
                    "known"
                } else {
                    "learning"
                }
            } else if let Some((rank, _)) = rank_info {
                // Very high-frequency function words (top 150) are treated as known baseline.
                if rank <= 150 {
                    "known"
                } else {
                    "unknown"
                }
            } else {
                "unknown"
            };

            let (lexicon_entry_id, pt_br_gloss, cefr_level) = match lex {
                Some((id, gloss, cefr, _)) => (Some(id), Some(gloss), Some(cefr)),
                None => (
                    None,
                    rank_info.and_then(|(_, sample)| sample),
                    None,
                ),
            };

            map.insert(
                lemma.clone(),
                LearnerLemmaStatus {
                    lemma,
                    status: status.to_string(),
                    lexicon_entry_id,
                    pt_br_gloss,
                    cefr_level,
                },
            );
        }

        Ok(map)
    })
}

/// Atomically mine a sentence from a reading into the learner's FSRS deck:
/// 1. Finds or creates a `lexicon_entries` row for `target_lemma`.
/// 2. Inserts a `sentences` row (`source = 'mined'`, linked to `reading_id` if present).
/// 3. Creates (or links) an `fsrs_cards` row due immediately for `profile_id`.
/// 4. If `reading_id` is provided, inserts a `reading_mined_cards` audit link.
pub fn mine_sentence_card(db: &Database, input: MineSentenceInput) -> Result<MineSentenceResult> {
    let sentence_text = input.sentence_text.trim();
    let target_lemma = input.target_lemma.trim().to_ascii_lowercase();
    if sentence_text.is_empty() || target_lemma.is_empty() {
        return Err(StorageError::Validation(
            "sentence_text and target_lemma must not be empty".to_string(),
        ));
    }

    let now = now_iso();
    let sentence_id = new_id("sent");
    let card_id = new_id("card");
    let mined_id = new_id("mine");

    db.with_tx(|tx| {
        // Verify reading exists if specified.
        let (cefr_level, domain) = if let Some(ref rid) = input.reading_id {
            tx.query_row(
                "SELECT cefr_level, domain FROM readings WHERE id = ?1",
                [rid],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
            )
            .optional()?
            .ok_or_else(|| StorageError::NotFound(format!("Reading {rid} not found")))?
        } else {
            ("A2".to_string(), "mined".to_string())
        };

        // 1. Find or create lexicon_entries row for target_lemma.
        let lexicon_entry_id: String = match tx
            .query_row(
                "SELECT id FROM lexicon_entries WHERE lemma = ?1 LIMIT 1",
                [&target_lemma],
                |r| r.get::<_, String>(0),
            )
            .optional()?
        {
            Some(existing_id) => existing_id,
            None => {
                let new_lex_id = new_id("lex");
                let gloss = if input.pt_br_gloss.trim().is_empty() {
                    target_lemma.clone()
                } else {
                    input.pt_br_gloss.trim().to_string()
                };
                let definition_en = format!("Mined vocabulary item ({gloss})");
                tx.execute(
                    "INSERT INTO lexicon_entries
                     (id, lemma, display_text, pos, cefr_level, frequency_rank, ngsl_band, ipa,
                      pt_br_gloss, definition_en, domain, example_en, example_pt, source, created_at)
                     VALUES (?1, ?2, ?3, 'other', ?4, NULL, NULL, NULL, ?5, ?6, ?7, ?8, ?9, 'mined', ?10)",
                    params![
                        new_lex_id,
                        target_lemma,
                        input.target_lemma.trim(),
                        cefr_level,
                        gloss,
                        definition_en,
                        domain,
                        sentence_text,
                        input.translation_pt.trim(),
                        now,
                    ],
                )?;
                new_lex_id
            }
        };

        // 2. Insert mined sentence.
        tx.execute(
            "INSERT INTO sentences
             (id, lexicon_entry_id, reading_id, text_en, text_pt, cloze_target,
              cefr_level, domain, audio_hash, source, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL, 'mined', ?9)",
            params![
                sentence_id,
                lexicon_entry_id,
                input.reading_id,
                sentence_text,
                input.translation_pt.trim(),
                input.target_lemma.trim(),
                cefr_level,
                domain,
                now,
            ],
        )?;

        // 3. Create or update FSRS card linked to this mined sentence.
        let existing_card_id: Option<String> = tx
            .query_row(
                "SELECT id FROM fsrs_cards
                 WHERE profile_id = ?1 AND lexicon_entry_id = ?2
                 LIMIT 1",
                params![input.profile_id, lexicon_entry_id],
                |r| r.get(0),
            )
            .optional()?;

        let final_card_id = match existing_card_id {
            Some(existing_id) => {
                tx.execute(
                    "UPDATE fsrs_cards
                     SET sentence_id = ?1, due_at = ?2, updated_at = ?2
                     WHERE id = ?3",
                    params![sentence_id, now, existing_id],
                )?;
                existing_id
            }
            None => {
                tx.execute(
                    "INSERT INTO fsrs_cards
                     (id, profile_id, lexicon_entry_id, sentence_id, card_type, state,
                      stability, difficulty, elapsed_days, scheduled_days, reps, lapses,
                      last_review_at, due_at, suspended, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, 'cloze', 'new', 0.0, 5.0, 0.0, 0.0, 0, 0,
                             NULL, ?5, 0, ?5, ?5)",
                    params![card_id, input.profile_id, lexicon_entry_id, sentence_id, now],
                )?;
                card_id
            }
        };

        // 4. Link into reading_mined_cards when associated with a reading.
        if let Some(ref rid) = input.reading_id {
            tx.execute(
                "INSERT INTO reading_mined_cards
                 (id, reading_id, profile_id, sentence_id, card_id, target_lemma, mined_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    mined_id,
                    rid,
                    input.profile_id,
                    sentence_id,
                    final_card_id,
                    target_lemma,
                    now,
                ],
            )?;
        }

        Ok(MineSentenceResult {
            reading_id: input.reading_id,
            lexicon_entry_id,
            sentence_id,
            card_id: final_card_id,
            target_lemma,
        })
    })
}

fn row_to_reading(row: &rusqlite::Row<'_>) -> rusqlite::Result<Reading> {
    let glossary_str: String = row.get(6)?;
    let glossary: HashMap<String, String> =
        serde_json::from_str(&glossary_str).unwrap_or_default();
    Ok(Reading {
        id: row.get(0)?,
        profile_id: row.get(1)?,
        title: row.get(2)?,
        cefr_level: row.get(3)?,
        domain: row.get(4)?,
        body: row.get(5)?,
        glossary,
        word_count: row.get(7)?,
        source: row.get(8)?,
        created_at: row.get(9)?,
        updated_at: row.get(10)?,
    })
}

fn extract_unique_lemmas(body: &str) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for raw in body.split_whitespace() {
        let cleaned = raw
            .trim_matches(|c: char| !c.is_ascii_alphabetic())
            .to_ascii_lowercase();
        if cleaned.len() >= 2 && seen.insert(cleaned.clone()) {
            out.push(cleaned);
        }
    }
    out
}
