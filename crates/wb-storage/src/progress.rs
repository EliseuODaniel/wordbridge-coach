//! Progress read models: Today dashboard, 18 competencies + confidence intervals,
//! honest curriculum coverage (524 curated vs 10,000 ranks), FSRS calibration events,
//! installed content packs, missions, speech assessments, and runtime metrics.

use chrono::{Duration, Utc};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use wb_core::fsrs::{simulate_workload_curve, WorkloadPoint};
use wb_core::pedagogy::FourStrandsBalance;
use wb_core::placement::PlacementSummary;

use crate::db::{new_id, now_iso, Database};
use crate::error::Result;
use crate::placement::get_latest_placement_summary;
use crate::strands::get_four_strands_balance;
use crate::study::{get_weak_words, WeakWordItem};

/// Active mission snapshot embedded in `TodaySummary`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveMissionSummary {
    pub id: String,
    pub slug: String,
    pub title: String,
    pub status: String,
    pub completed_steps: i64,
    pub total_steps: i64,
    pub mastery_score: f64,
}

/// Recommended reading snapshot embedded in `TodaySummary`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecommendedReadingSummary {
    pub id: String,
    pub title: String,
    pub cefr_level: String,
    pub domain: String,
    pub known_ratio: f64,
}

/// Today dashboard payload (`GET /api/v1/today`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TodaySummary {
    pub profile_id: String,
    pub date: String,
    pub due_count: i64,
    pub new_available: i64,
    pub reviewed_today: i64,
    pub streak_days: i64,
    pub estimated_retention: f64,
    pub active_mission: Option<ActiveMissionSummary>,
    pub recommended_reading: Option<RecommendedReadingSummary>,
    pub weak_words: Vec<WeakWordItem>,
}

/// Daily activity bucket.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DailyActivityPoint {
    pub date: String,
    pub reviews: i64,
    pub correct: i64,
    pub new_cards: i64,
}

/// CEFR mastery breakdown row.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CefrBreakdownRow {
    pub cefr_level: String,
    pub known: i64,
    pub total: i64,
}

/// Skill graph edge row.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkillGraphEdge {
    pub skill_key: String,
    pub category: String,
    pub mastery_score: f64,
    pub exposure_count: i64,
    pub error_count: i64,
}

/// Competency node with beta confidence interval (instructional, not CEFR certification).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompetencyStatus {
    pub code: String,
    pub name: String,
    pub description: String,
    pub cefr_level: String,
    pub modality: String,
    pub can_do_descriptor: String,
    pub parent_code: Option<String>,
    pub prerequisites: Vec<String>,
    pub sequence: i64,
    pub observation_count: i64,
    pub mastery_mean: f64,
    pub ci_low: f64,
    pub ci_high: f64,
}

/// Honest curriculum coverage metrics (`524` curated deliverable vs `2,809` NGSL vs `10,000` ranks).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CurriculumCoverage {
    pub curated_words: i64,
    pub curated_sentences: i64,
    pub ngsl_lemmas: i64,
    pub frequency_ranks_total: i64,
    pub curated_within_top_1000: i64,
    pub learner_known_lemmas: i64,
    pub learner_learning_lemmas: i64,
}

/// Single FSRS calibration observation from `learning_events`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CalibrationEvent {
    pub event_id: String,
    pub predicted_retrievability: f64,
    pub observed_recall: bool,
    pub rating: i64,
    pub created_at: String,
}

/// Calibration summary metrics.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CalibrationSummary {
    pub sample_size: i64,
    pub target_retention: f64,
    pub observed_retention: f64,
    pub brier_score: f64,
    pub rmse_bins: f64,
    pub log_loss: f64,
}

/// Installed content pack row (`content_packs`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContentPackInfo {
    pub id: String,
    pub name: String,
    pub version: String,
    pub artifact: String,
    pub sha256: String,
    pub item_count: i64,
    pub installed_at: String,
}

/// Mission with per-profile progress (`GET /api/v1/missions`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MissionWithProgress {
    pub id: String,
    pub slug: String,
    pub title: String,
    pub description: String,
    pub cefr_level: String,
    pub domain: String,
    pub target_lemmas: Vec<String>,
    pub is_custom: bool,
    pub status: String,
    pub completed_steps: i64,
    pub total_steps: i64,
    pub mastery_score: f64,
}

/// Full progress report (`GET /api/v1/progress`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProgressReport {
    pub profile_id: String,
    pub days: i64,
    pub total_reviews: i64,
    pub known_lemmas: i64,
    pub learning_lemmas: i64,
    pub average_retention: f64,
    pub streak_days: i64,
    pub daily_activity: Vec<DailyActivityPoint>,
    pub cefr_breakdown: Vec<CefrBreakdownRow>,
    pub skill_graph: Vec<SkillGraphEdge>,
    pub competencies: Vec<CompetencyStatus>,
    pub curriculum_coverage: CurriculumCoverage,
    pub calibration: CalibrationSummary,
    pub content_packs: Vec<ContentPackInfo>,
    pub four_strands: FourStrandsBalance,
    pub fsrs_workload_curve: Vec<WorkloadPoint>,
    pub placement_summary: Option<PlacementSummary>,
}

/// Alias for `ProgressReport` used by v2.1 API handlers.
pub type ProgressResponse = ProgressReport;

/// Input for creating a custom mission.
#[derive(Debug, Clone, Deserialize)]
pub struct CreateMissionInput {
    pub profile_id: Option<String>,
    pub title: String,
    pub description: String,
    pub cefr_level: String,
    pub domain: String,
    pub target_lemmas: Vec<String>,
    #[serde(default = "default_total_steps")]
    pub total_steps: i64,
}

fn default_total_steps() -> i64 {
    4
}

/// Input for persisting a speech assessment (`speech_assessments`).
#[derive(Debug, Clone, Deserialize)]
pub struct SaveSpeechAssessmentInput {
    pub profile_id: String,
    pub card_id: Option<String>,
    pub reference_text: String,
    pub transcript: String,
    pub wer: f64,
    pub cer: f64,
    pub pronunciation_score: f64,
    pub phoneme_feedback_json: String,
    pub engine: String,
    pub duration_ms: i64,
}

/// Runtime DB stats for `GET /api/v1/runtime/metrics`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RuntimeDbMetrics {
    pub lexicon_entries: i64,
    pub total_profiles: i64,
    pub total_reviews: i64,
    pub db_size_bytes: u64,
}

/// Build the Today dashboard summary (`GET /api/v1/today`).
pub fn get_today_summary(db: &Database, profile_id: &str) -> Result<TodaySummary> {
    let now_dt = Utc::now();
    let now = now_dt.format("%Y-%m-%dT%H:%M:%SZ").to_string();
    let today = now_dt.format("%Y-%m-%d").to_string();

    let weak_words = get_weak_words(db, profile_id, 5)?;
    let readings = crate::readings::list_readings(db, profile_id, None, None)?;
    let recommended_reading = readings.into_iter().next().map(|r| RecommendedReadingSummary {
        id: r.id,
        title: r.title,
        cefr_level: r.cefr_level,
        domain: r.domain,
        known_ratio: r.known_ratio,
    });

    db.with_conn(|conn| {
        let (daily_new_limit, desired_retention, active_mission_id): (i64, f64, Option<String>) =
            conn.query_row(
                "SELECT daily_new_limit, desired_retention, active_mission_id
                 FROM profiles WHERE id = ?1",
                [profile_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )?;

        let due_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM fsrs_cards
             WHERE profile_id = ?1 AND suspended = 0 AND due_at <= ?2",
            params![profile_id, now],
            |r| r.get(0),
        )?;

        let created_today: i64 = conn.query_row(
            "SELECT COUNT(*) FROM fsrs_cards
             WHERE profile_id = ?1
               AND created_at LIKE ?2
               AND NOT (state = 'review' AND reps = 0 AND last_review_at IS NULL)",
            params![profile_id, format!("{today}%")],
            |r| r.get(0),
        )?;
        let new_available = (daily_new_limit - created_today).max(0);

        let reviewed_today: i64 = conn.query_row(
            "SELECT COUNT(*) FROM review_logs
             WHERE profile_id = ?1 AND reviewed_at LIKE ?2",
            params![profile_id, format!("{today}%")],
            |r| r.get(0),
        )?;

        let streak_days = compute_streak_days(conn, profile_id, &today)?;

        let observed_ret: Option<f64> = conn
            .query_row(
                "SELECT AVG(CASE WHEN rating >= 2 THEN 1.0 ELSE 0.0 END)
                 FROM review_logs WHERE profile_id = ?1",
                [profile_id],
                |r| r.get(0),
            )
            .optional()?
            .flatten();
        let estimated_retention = round4(observed_ret.unwrap_or(desired_retention));

        let active_mission = if let Some(mid) = active_mission_id {
            conn.query_row(
                "SELECT m.id, m.slug, m.title, m.goal_json,
                        COALESCE(mp.status, 'not_started'),
                        COALESCE(mp.completed_steps, 0),
                        COALESCE(mp.total_steps, 0),
                        COALESCE(mp.mastery_score, 0.0)
                 FROM missions m
                 LEFT JOIN mission_progress mp
                   ON mp.mission_id = m.id AND mp.profile_id = ?1
                 WHERE m.id = ?2",
                params![profile_id, mid],
                |r| {
                    let goal_str: String = r.get(3)?;
                    let goal_steps = serde_json::from_str::<serde_json::Value>(&goal_str)
                        .ok()
                        .and_then(|v| v.get("total_steps").and_then(|s| s.as_i64()))
                        .unwrap_or(4);
                    let mp_total: i64 = r.get(6)?;
                    Ok(ActiveMissionSummary {
                        id: r.get(0)?,
                        slug: r.get(1)?,
                        title: r.get(2)?,
                        status: r.get(4)?,
                        completed_steps: r.get(5)?,
                        total_steps: if mp_total > 0 { mp_total } else { goal_steps },
                        mastery_score: r.get(7)?,
                    })
                },
            )
            .optional()?
        } else {
            None
        };

        Ok(TodaySummary {
            profile_id: profile_id.to_string(),
            date: today,
            due_count,
            new_available,
            reviewed_today,
            streak_days,
            estimated_retention,
            active_mission,
            recommended_reading,
            weak_words,
        })
    })
}

/// Return all 18 competencies with prerequisites and beta-evidence confidence intervals.
pub fn get_competency_tree(db: &Database, profile_id: &str) -> Result<Vec<CompetencyStatus>> {
    db.with_conn(|conn| {
        let mut comp_stmt = conn.prepare(
            "SELECT code, name, description, cefr_level, modality, can_do_descriptor,
                    parent_code, sequence
             FROM competencies
             ORDER BY sequence ASC, code ASC",
        )?;
        let mut prereq_stmt = conn.prepare(
            "SELECT prerequisite_code FROM competency_prerequisites
             WHERE skill_code = ?1 ORDER BY prerequisite_code ASC",
        )?;
        let mut obs_stmt = conn.prepare(
            "SELECT COUNT(*), COALESCE(SUM(COALESCE(score, 0.0)), 0.0)
             FROM learning_events
             WHERE profile_id = ?1 AND skill_code = ?2",
        )?;

        let rows = comp_stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, Option<String>>(6)?,
                r.get::<_, i64>(7)?,
            ))
        })?;

        let mut out = Vec::new();
        for row in rows {
            let (code, name, description, cefr_level, modality, can_do, parent_code, sequence) =
                row?;
            let prereqs = prereq_stmt
                .query_map([&code], |r| r.get::<_, String>(0))?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            let (n, sum_score): (i64, f64) =
                obs_stmt.query_row(params![profile_id, &code], |r| Ok((r.get(0)?, r.get(1)?)))?;

            // Beta(1 + s, 1 + (n - s)) posterior mean + approximate 90% interval.
            let alpha = 1.0 + sum_score.clamp(0.0, n as f64);
            let beta = 1.0 + (n as f64 - sum_score.clamp(0.0, n as f64));
            let mean = alpha / (alpha + beta);
            let var = (alpha * beta) / ((alpha + beta).powi(2) * (alpha + beta + 1.0));
            let half_width = 1.645 * var.sqrt();

            out.push(CompetencyStatus {
                code,
                name,
                description,
                cefr_level,
                modality,
                can_do_descriptor: can_do,
                parent_code,
                prerequisites: prereqs,
                sequence,
                observation_count: n,
                mastery_mean: round4(mean),
                ci_low: round4((mean - half_width).clamp(0.0, 1.0)),
                ci_high: round4((mean + half_width).clamp(0.0, 1.0)),
            });
        }
        Ok(out)
    })
}

/// Return honest curriculum coverage (`524` curated deliverable vs `10,000` frequency ranks).
pub fn get_curriculum_coverage(db: &Database, profile_id: &str) -> Result<CurriculumCoverage> {
    db.with_conn(|conn| {
        let curated_words: i64 = conn.query_row(
            "SELECT COUNT(*) FROM lexicon_entries WHERE source = 'everyday-en-v3' OR source = 'everyday_en_v3'",
            [],
            |r| r.get(0),
        )?;
        let curated_sentences: i64 = conn.query_row(
            "SELECT COUNT(*) FROM sentences WHERE source = 'curated'",
            [],
            |r| r.get(0),
        )?;
        let ngsl_lemmas: i64 = conn.query_row(
            "SELECT COALESCE(item_count, 0) FROM content_packs WHERE id = 'pack-ngsl-1.2'",
            [],
            |r| r.get(0),
        )
        .optional()?
        .unwrap_or(0);
        let frequency_ranks_total: i64 =
            conn.query_row("SELECT COUNT(*) FROM frequency_ranks", [], |r| r.get(0))?;
        let curated_within_top_1000: i64 = conn.query_row(
            "SELECT COUNT(*) FROM lexicon_entries
             WHERE frequency_rank IS NOT NULL AND frequency_rank <= 1000",
            [],
            |r| r.get(0),
        )?;
        let learner_known_lemmas: i64 = conn.query_row(
            "SELECT COUNT(DISTINCT lexicon_entry_id) FROM fsrs_cards
             WHERE profile_id = ?1 AND state = 'review' AND (stability >= 3.0 OR reps >= 2)",
            [profile_id],
            |r| r.get(0),
        )?;
        let learner_learning_lemmas: i64 = conn.query_row(
            "SELECT COUNT(DISTINCT lexicon_entry_id) FROM fsrs_cards
             WHERE profile_id = ?1 AND reps > 0 AND NOT (state = 'review' AND (stability >= 3.0 OR reps >= 2))",
            [profile_id],
            |r| r.get(0),
        )?;

        Ok(CurriculumCoverage {
            curated_words,
            curated_sentences,
            ngsl_lemmas,
            frequency_ranks_total,
            curated_within_top_1000,
            learner_known_lemmas,
            learner_learning_lemmas,
        })
    })
}

/// Return FSRS calibration observations from `learning_events` within the last `days`.
pub fn get_calibration_events(
    db: &Database,
    profile_id: &str,
    days: i64,
) -> Result<Vec<CalibrationEvent>> {
    let cutoff = (Utc::now() - Duration::days(days.clamp(1, 365)))
        .format("%Y-%m-%dT%H:%M:%SZ")
        .to_string();
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, predicted_retrievability, observed_recall, rating, created_at
             FROM learning_events
             WHERE profile_id = ?1
               AND event_type = 'review_submitted'
               AND predicted_retrievability IS NOT NULL
               AND observed_recall IS NOT NULL
               AND created_at >= ?2
             ORDER BY created_at ASC",
        )?;
        let rows = stmt.query_map(params![profile_id, cutoff], |r| {
            Ok(CalibrationEvent {
                event_id: r.get(0)?,
                predicted_retrievability: r.get(1)?,
                observed_recall: r.get::<_, i64>(2)? != 0,
                rating: r.get(3)?,
                created_at: r.get(4)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    })
}

/// Compute FSRS calibration summary (Brier score, log-loss, RMSE bins, target vs observed).
pub fn compute_calibration_summary(
    db: &Database,
    profile_id: &str,
    days: i64,
) -> Result<CalibrationSummary> {
    let target_retention: f64 = db.with_conn(|conn| {
        Ok(conn
            .query_row(
                "SELECT desired_retention FROM profiles WHERE id = ?1",
                [profile_id],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or(0.90))
    })?;

    let events = get_calibration_events(db, profile_id, days)?;
    if events.is_empty() {
        return Ok(CalibrationSummary {
            sample_size: 0,
            target_retention,
            observed_retention: 0.0,
            brier_score: 0.0,
            rmse_bins: 0.0,
            log_loss: 0.0,
        });
    }

    let n = events.len() as f64;
    let mut sum_obs = 0.0;
    let mut sum_brier = 0.0;
    let mut sum_logloss = 0.0;
    let mut bins: [(f64, f64, usize); 10] = [(0.0, 0.0, 0); 10];

    for ev in &events {
        let p = ev.predicted_retrievability.clamp(1e-6, 1.0 - 1e-6);
        let y = if ev.observed_recall { 1.0 } else { 0.0 };
        sum_obs += y;
        sum_brier += (p - y).powi(2);
        sum_logloss += -(y * p.ln() + (1.0 - y) * (1.0 - p).ln());
        let b = ((p * 10.0).floor() as usize).min(9);
        bins[b].0 += p;
        bins[b].1 += y;
        bins[b].2 += 1;
    }

    let mut weighted_sq = 0.0;
    for (sum_p, sum_y, count) in bins {
        if count > 0 {
            let mean_p = sum_p / count as f64;
            let mean_y = sum_y / count as f64;
            weighted_sq += (count as f64 / n) * (mean_p - mean_y).powi(2);
        }
    }

    Ok(CalibrationSummary {
        sample_size: events.len() as i64,
        target_retention: round4(target_retention),
        observed_retention: round4(sum_obs / n),
        brier_score: round4(sum_brier / n),
        rmse_bins: round4(weighted_sq.sqrt()),
        log_loss: round4(sum_logloss / n),
    })
}

/// Persist a computed calibration snapshot (`calibration_snapshots`).
pub fn save_calibration_snapshot(
    db: &Database,
    profile_id: &str,
    summary: &CalibrationSummary,
    recommended_w: &[f64],
) -> Result<String> {
    let id = new_id("cal");
    let now = now_iso();
    let w_json = serde_json::to_string(recommended_w)?;
    db.with_tx(|tx| {
        tx.execute(
            "INSERT INTO calibration_snapshots
             (id, profile_id, sample_size, target_retention, observed_retention,
              rmse_bins, log_loss, recommended_w_json, computed_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                id,
                profile_id,
                summary.sample_size,
                summary.target_retention,
                summary.observed_retention,
                summary.rmse_bins,
                summary.log_loss,
                w_json,
                now,
            ],
        )?;
        Ok(())
    })?;
    Ok(id)
}

/// List all installed content packs (`content_packs`).
pub fn list_content_packs(db: &Database) -> Result<Vec<ContentPackInfo>> {
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, name, version, artifact, sha256, item_count, installed_at
             FROM content_packs ORDER BY id ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(ContentPackInfo {
                id: r.get(0)?,
                name: r.get(1)?,
                version: r.get(2)?,
                artifact: r.get(3)?,
                sha256: r.get(4)?,
                item_count: r.get(5)?,
                installed_at: r.get(6)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    })
}

/// Build the full progress report (`GET /api/v1/progress`).
pub fn get_progress_report(db: &Database, profile_id: &str, days: i64) -> Result<ProgressReport> {
    let clamped_days = days.clamp(7, 365);
    let cutoff = (Utc::now() - Duration::days(clamped_days))
        .format("%Y-%m-%dT%H:%M:%SZ")
        .to_string();
    let today = Utc::now().format("%Y-%m-%d").to_string();

    let competencies = get_competency_tree(db, profile_id)?;
    let curriculum_coverage = get_curriculum_coverage(db, profile_id)?;
    let calibration = compute_calibration_summary(db, profile_id, clamped_days)?;
    let content_packs = list_content_packs(db)?;
    let four_strands = get_four_strands_balance(db, profile_id, 7)?;
    let placement_summary = get_latest_placement_summary(db, profile_id)?;

    db.with_conn(|conn| {
        let total_reviews: i64 = conn.query_row(
            "SELECT COUNT(*) FROM review_logs WHERE profile_id = ?1",
            [profile_id],
            |r| r.get(0),
        )?;
        let average_retention: f64 = conn
            .query_row(
                "SELECT AVG(CASE WHEN rating >= 2 THEN 1.0 ELSE 0.0 END)
                 FROM review_logs WHERE profile_id = ?1",
                [profile_id],
                |r| r.get::<_, Option<f64>>(0),
            )?
            .unwrap_or(0.0);
        let streak_days = compute_streak_days(conn, profile_id, &today)?;

        // Daily activity grouped by date prefix.
        let mut daily_stmt = conn.prepare(
            "SELECT substr(reviewed_at, 1, 10) AS day,
                    COUNT(*) AS reviews,
                    SUM(CASE WHEN rating >= 2 THEN 1 ELSE 0 END) AS correct
             FROM review_logs
             WHERE profile_id = ?1 AND reviewed_at >= ?2
             GROUP BY day
             ORDER BY day ASC",
        )?;
        let daily_activity = daily_stmt
            .query_map(params![profile_id, cutoff], |r| {
                Ok(DailyActivityPoint {
                    date: r.get(0)?,
                    reviews: r.get(1)?,
                    correct: r.get(2)?,
                    new_cards: 0,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;

        // CEFR breakdown.
        let mut cefr_stmt = conn.prepare(
            "SELECT l.cefr_level,
                    COUNT(DISTINCT l.id) AS total,
                    COUNT(DISTINCT CASE
                        WHEN c.state = 'review' AND (c.stability >= 3.0 OR c.reps >= 2)
                        THEN l.id END) AS known
             FROM lexicon_entries l
             LEFT JOIN fsrs_cards c
               ON c.lexicon_entry_id = l.id AND c.profile_id = ?1
             GROUP BY l.cefr_level
             ORDER BY l.cefr_level ASC",
        )?;
        let cefr_breakdown = cefr_stmt
            .query_map([profile_id], |r| {
                Ok(CefrBreakdownRow {
                    cefr_level: r.get(0)?,
                    total: r.get(1)?,
                    known: r.get(2)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;

        // Skill graph edges.
        let mut skill_stmt = conn.prepare(
            "SELECT skill_key, category, mastery_score, exposure_count, error_count
             FROM skill_edges
             WHERE profile_id = ?1
             ORDER BY exposure_count DESC, skill_key ASC",
        )?;
        let skill_graph = skill_stmt
            .query_map([profile_id], |r| {
                Ok(SkillGraphEdge {
                    skill_key: r.get(0)?,
                    category: r.get(1)?,
                    mastery_score: r.get(2)?,
                    exposure_count: r.get(3)?,
                    error_count: r.get(4)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;

        // FSRS-6 retention vs. daily review workload curve.
        let mut stab_stmt = conn.prepare(
            "SELECT stability FROM fsrs_cards
             WHERE profile_id = ?1 AND suspended = 0 AND stability > 0.0",
        )?;
        let stabilities: Vec<f64> = stab_stmt
            .query_map([profile_id], |r| r.get::<_, f64>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let fsrs_workload_curve =
            simulate_workload_curve(&stabilities, &[0.80, 0.85, 0.90, 0.93, 0.95]);

        Ok(ProgressReport {
            profile_id: profile_id.to_string(),
            days: clamped_days,
            total_reviews,
            known_lemmas: curriculum_coverage.learner_known_lemmas,
            learning_lemmas: curriculum_coverage.learner_learning_lemmas,
            average_retention: round4(average_retention),
            streak_days,
            daily_activity,
            cefr_breakdown,
            skill_graph,
            competencies,
            curriculum_coverage,
            calibration,
            content_packs,
            four_strands,
            fsrs_workload_curve,
            placement_summary,
        })
    })
}

/// List missions with per-profile progress (`GET /api/v1/missions`).
pub fn list_missions(
    db: &Database,
    profile_id: &str,
    cefr_level: Option<&str>,
    domain: Option<&str>,
) -> Result<Vec<MissionWithProgress>> {
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT m.id, m.slug, m.title, m.description, m.cefr_level, m.domain,
                    m.goal_json, m.target_lemmas_json, m.is_custom,
                    COALESCE(mp.status, 'not_started'),
                    COALESCE(mp.completed_steps, 0),
                    COALESCE(mp.total_steps, 0),
                    COALESCE(mp.mastery_score, 0.0)
             FROM missions m
             LEFT JOIN mission_progress mp
               ON mp.mission_id = m.id AND mp.profile_id = ?1
             WHERE (m.profile_id IS NULL OR m.profile_id = ?1)
               AND (?2 IS NULL OR m.cefr_level = ?2)
               AND (?3 IS NULL OR m.domain = ?3)
             ORDER BY m.is_custom ASC, m.cefr_level ASC, m.id ASC",
        )?;
        let rows = stmt.query_map(params![profile_id, cefr_level, domain], |r| {
            let goal_str: String = r.get(6)?;
            let goal_steps = serde_json::from_str::<serde_json::Value>(&goal_str)
                .ok()
                .and_then(|v| v.get("total_steps").and_then(|s| s.as_i64()))
                .unwrap_or(4);
            let lemmas_str: String = r.get(7)?;
            let target_lemmas: Vec<String> =
                serde_json::from_str(&lemmas_str).unwrap_or_default();
            let mp_total: i64 = r.get(11)?;
            Ok(MissionWithProgress {
                id: r.get(0)?,
                slug: r.get(1)?,
                title: r.get(2)?,
                description: r.get(3)?,
                cefr_level: r.get(4)?,
                domain: r.get(5)?,
                target_lemmas,
                is_custom: r.get::<_, i64>(8)? != 0,
                status: r.get(9)?,
                completed_steps: r.get(10)?,
                total_steps: if mp_total > 0 { mp_total } else { goal_steps },
                mastery_score: r.get(12)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    })
}

/// Create a custom study mission.
pub fn create_mission(db: &Database, input: CreateMissionInput) -> Result<MissionWithProgress> {
    let id = new_id("mission-custom");
    let slug = format!(
        "custom-{}",
        uuid::Uuid::new_v4().to_string().split('-').next().unwrap_or("x")
    );
    let now = now_iso();
    let goal_json = serde_json::json!({ "total_steps": input.total_steps.max(1) }).to_string();
    let lemmas_json = serde_json::to_string(&input.target_lemmas)?;

    db.with_tx(|tx| {
        tx.execute(
            "INSERT INTO missions
             (id, slug, title, description, cefr_level, domain, goal_json,
              target_lemmas_json, is_custom, profile_id, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9, ?10)",
            params![
                id,
                slug,
                input.title.trim(),
                input.description.trim(),
                input.cefr_level.trim(),
                input.domain.trim(),
                goal_json,
                lemmas_json,
                input.profile_id,
                now,
            ],
        )?;
        Ok(())
    })?;

    Ok(MissionWithProgress {
        id,
        slug,
        title: input.title,
        description: input.description,
        cefr_level: input.cefr_level,
        domain: input.domain,
        target_lemmas: input.target_lemmas,
        is_custom: true,
        status: "not_started".to_string(),
        completed_steps: 0,
        total_steps: input.total_steps.max(1),
        mastery_score: 0.0,
    })
}

/// Save a speech assessment record (`speech_assessments`).
pub fn save_speech_assessment(db: &Database, input: SaveSpeechAssessmentInput) -> Result<String> {
    let id = new_id("asr");
    let now = now_iso();
    db.with_tx(|tx| {
        tx.execute(
            "INSERT INTO speech_assessments
             (id, profile_id, card_id, reference_text, transcript, wer, cer,
              pronunciation_score, phoneme_feedback_json, engine, duration_ms, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                id,
                input.profile_id,
                input.card_id,
                input.reference_text,
                input.transcript,
                input.wer,
                input.cer,
                input.pronunciation_score,
                input.phoneme_feedback_json,
                input.engine,
                input.duration_ms.max(0),
                now,
            ],
        )?;
        Ok(())
    })?;
    Ok(id)
}

/// Return database runtime counts for `/health` and `/api/v1/runtime/metrics`.
pub fn get_runtime_db_metrics(db: &Database) -> Result<RuntimeDbMetrics> {
    db.with_conn(|conn| {
        let lexicon_entries: i64 =
            conn.query_row("SELECT COUNT(*) FROM lexicon_entries", [], |r| r.get(0))?;
        let total_profiles: i64 =
            conn.query_row("SELECT COUNT(*) FROM profiles", [], |r| r.get(0))?;
        let total_reviews: i64 =
            conn.query_row("SELECT COUNT(*) FROM review_logs", [], |r| r.get(0))?;
        Ok(RuntimeDbMetrics {
            lexicon_entries,
            total_profiles,
            total_reviews,
            db_size_bytes: db.db_size_bytes(),
        })
    })
}

fn compute_streak_days(
    conn: &rusqlite::Connection,
    profile_id: &str,
    today: &str,
) -> Result<i64> {
    let mut stmt = conn.prepare(
        "SELECT DISTINCT substr(reviewed_at, 1, 10) AS day
         FROM review_logs
         WHERE profile_id = ?1
         ORDER BY day DESC
         LIMIT 365",
    )?;
    let days: Vec<String> = stmt
        .query_map([profile_id], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    if days.is_empty() {
        return Ok(0);
    }

    let Ok(mut expected) = chrono::NaiveDate::parse_from_str(today, "%Y-%m-%d") else {
        return Ok(0);
    };

    let mut streak = 0i64;
    for day_str in days {
        let Ok(d) = chrono::NaiveDate::parse_from_str(&day_str, "%Y-%m-%d") else {
            break;
        };
        if d == expected {
            streak += 1;
            expected -= Duration::days(1);
        } else if streak == 0 && d == expected - Duration::days(1) {
            streak += 1;
            expected = d - Duration::days(1);
        } else {
            break;
        }
    }
    Ok(streak)
}

fn round4(v: f64) -> f64 {
    (v * 10_000.0).round() / 10_000.0
}
