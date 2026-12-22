//! Nation's Four Strands telemetry & 4-3-2 speaking fluency runs persistence.

use chrono::{Duration, Utc};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use wb_core::pedagogy::{
    compute_four_strands_balance, FourStrandsBalance, Strand, StrandActivity,
};

use crate::db::{new_id, now_iso, Database};
use crate::error::{Result, StorageError};

/// Single timed round inside a 4-3-2 speaking fluency run.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FluencyRoundInput {
    pub round: u8,
    pub target_seconds: f64,
    pub actual_seconds: f64,
    pub word_count: u32,
    pub wpm: f64,
    pub pause_ratio: f64,
    #[serde(default)]
    pub transcript: Option<String>,
}

/// Request payload for `POST /api/v1/speech/fluency-432`.
#[derive(Debug, Clone, Deserialize)]
pub struct RecordFluency432Request {
    pub profile_id: String,
    pub topic: String,
    #[serde(default = "default_fluency_mode")]
    pub mode: String,
    pub rounds: Vec<FluencyRoundInput>,
}

fn default_fluency_mode() -> String {
    "compact_90_60_45".to_string()
}

/// Response returned after persisting a 4-3-2 fluency run.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Fluency432Result {
    pub id: String,
    pub profile_id: String,
    pub topic: String,
    pub mode: String,
    pub rounds: Vec<FluencyRoundInput>,
    pub wpm_delta_pct: f64,
    pub pause_reduction_pct: f64,
    pub total_minutes: f64,
    pub feedback_pt: String,
    pub created_at: String,
}

/// Parse a snake_case strand string into `wb_core::pedagogy::Strand`.
pub fn parse_strand(raw: &str) -> Strand {
    match raw.trim().to_ascii_lowercase().as_str() {
        "meaning_input" | "input" | "listening" | "reading" => Strand::MeaningInput,
        "meaning_output" | "output" | "speaking" | "production" | "recall" | "roleplay" => {
            Strand::MeaningOutput
        }
        "fluency" | "fluency_432" | "sprint" | "shadowing" => Strand::Fluency,
        _ => Strand::LanguageFocused,
    }
}

/// Serialize `Strand` to its canonical DB string value.
pub fn strand_as_str(strand: Strand) -> &'static str {
    match strand {
        Strand::MeaningInput => "meaning_input",
        Strand::MeaningOutput => "meaning_output",
        Strand::LanguageFocused => "language_focused",
        Strand::Fluency => "fluency",
    }
}

/// Record a strand activity event in `strand_logs`.
pub fn log_strand_activity(
    db: &Database,
    profile_id: &str,
    strand: Strand,
    duration_seconds: f64,
    source: &str,
) -> Result<String> {
    db.with_tx(|tx| log_strand_activity_tx(tx, profile_id, strand, duration_seconds, source))
}

/// Transaction-scoped helper to log a strand activity atomically alongside other writes.
pub(crate) fn log_strand_activity_tx(
    tx: &rusqlite::Transaction<'_>,
    profile_id: &str,
    strand: Strand,
    duration_seconds: f64,
    source: &str,
) -> Result<String> {
    let id = new_id("str");
    let now = now_iso();
    let clamped_secs = if duration_seconds.is_finite() {
        duration_seconds.max(1.0)
    } else {
        1.0
    };
    tx.execute(
        "INSERT INTO strand_logs (id, profile_id, strand, duration_seconds, source, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            id,
            profile_id,
            strand_as_str(strand),
            clamped_secs,
            source,
            now,
        ],
    )?;
    Ok(id)
}

/// Query `strand_logs` over the last `window_days` days and compute Paul Nation's Four Strands balance.
pub fn get_four_strands_balance(
    db: &Database,
    profile_id: &str,
    window_days: u32,
) -> Result<FourStrandsBalance> {
    let clamped_days = window_days.clamp(1, 365);
    let cutoff = (Utc::now() - Duration::days(clamped_days as i64))
        .format("%Y-%m-%dT%H:%M:%SZ")
        .to_string();

    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT strand, COALESCE(SUM(duration_seconds), 0.0), COUNT(*)
             FROM strand_logs
             WHERE profile_id = ?1 AND created_at >= ?2
             GROUP BY strand",
        )?;
        let activities: Vec<StrandActivity> = stmt
            .query_map(params![profile_id, cutoff], |r| {
                let raw_strand: String = r.get(0)?;
                let total_secs: f64 = r.get(1)?;
                let count: i64 = r.get(2)?;
                Ok(StrandActivity {
                    strand: parse_strand(&raw_strand),
                    minutes: total_secs / 60.0,
                    events: count.max(0) as u32,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;

        Ok(compute_four_strands_balance(clamped_days, &activities))
    })
}

/// Persist a 4-3-2 speaking fluency run, compute Round 3 vs Round 1 speed & pause gains,
/// log total time into `strand_logs` under `"fluency"`, and return PT-BR feedback.
pub fn record_fluency_432(
    db: &Database,
    req: &RecordFluency432Request,
) -> Result<Fluency432Result> {
    let topic = req.topic.trim();
    if topic.is_empty() {
        return Err(StorageError::Validation(
            "Fluency 4-3-2 topic must not be empty".to_string(),
        ));
    }
    if req.rounds.is_empty() {
        return Err(StorageError::Validation(
            "Fluency 4-3-2 requires at least one round".to_string(),
        ));
    }

    let first = &req.rounds[0];
    let last = req.rounds.last().unwrap_or(first);

    let wpm_delta_pct = if first.wpm > 0.0 && last.wpm.is_finite() {
        round2(((last.wpm - first.wpm) / first.wpm) * 100.0)
    } else {
        0.0
    };

    let pause_reduction_pct = if first.pause_ratio > 0.0 && last.pause_ratio.is_finite() {
        round2(((first.pause_ratio - last.pause_ratio) / first.pause_ratio) * 100.0)
    } else {
        0.0
    };

    let total_secs: f64 = req
        .rounds
        .iter()
        .map(|r| {
            if r.actual_seconds.is_finite() && r.actual_seconds > 0.0 {
                r.actual_seconds
            } else {
                r.target_seconds.max(0.0)
            }
        })
        .sum();
    let total_minutes = round2(total_secs / 60.0);

    let mode = if req.mode.trim().is_empty() {
        default_fluency_mode()
    } else {
        req.mode.trim().to_string()
    };

    let id = new_id("flu");
    let now = now_iso();
    let rounds_json = serde_json::to_string(&req.rounds)?;

    db.with_tx(|tx| {
        tx.execute(
            "INSERT INTO fluency_runs
             (id, profile_id, run_type, topic, mode, rounds_json,
              wpm_delta_pct, pause_reduction_pct, created_at)
             VALUES (?1, ?2, '432', ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                id,
                req.profile_id,
                topic,
                mode,
                rounds_json,
                wpm_delta_pct,
                pause_reduction_pct,
                now,
            ],
        )?;

        log_strand_activity_tx(
            tx,
            &req.profile_id,
            Strand::Fluency,
            total_secs.max(15.0),
            "fluency_432",
        )?;
        Ok(())
    })?;

    let feedback_pt = build_fluency_feedback_pt(
        first.wpm,
        last.wpm,
        wpm_delta_pct,
        pause_reduction_pct,
        req.rounds.len(),
    );

    Ok(Fluency432Result {
        id,
        profile_id: req.profile_id.clone(),
        topic: topic.to_string(),
        mode,
        rounds: req.rounds.clone(),
        wpm_delta_pct,
        pause_reduction_pct,
        total_minutes,
        feedback_pt,
        created_at: now,
    })
}

fn build_fluency_feedback_pt(
    wpm_start: f64,
    wpm_end: f64,
    wpm_delta_pct: f64,
    pause_reduction_pct: f64,
    round_count: usize,
) -> String {
    if round_count < 2 {
        return format!(
            "Rodada inicial registrada ({:.0} ppm). Complete as 3 rodadas do método 4-3-2 para acelerar a automaticidade.",
            wpm_start
        );
    }
    if wpm_delta_pct >= 10.0 && pause_reduction_pct >= 10.0 {
        format!(
            "Excelente ganho de fluência! Sua cadência subiu de {:.0} para {:.0} ppm ({:+.1}%) e as pausas caíram {:.1}% entre a 1ª e a última rodada.",
            wpm_start, wpm_end, wpm_delta_pct, pause_reduction_pct
        )
    } else if wpm_delta_pct > 0.0 {
        format!(
            "Bom avanço de ritmo: {:.0} → {:.0} ppm ({:+.1}%). Repetir a mesma história sob tempo decrescente consolida chunks prontos na fala.",
            wpm_start, wpm_end, wpm_delta_pct
        )
    } else {
        format!(
            "Treino 4-3-2 concluído ({:.0} → {:.0} ppm). Na próxima rodada, mantenha ideias simples e vocabulário já conhecido para destravar a velocidade.",
            wpm_start, wpm_end
        )
    }
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}
