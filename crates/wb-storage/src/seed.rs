//! Idempotent content seeder with fail-closed SHA-256 manifest verification.
//!
//! Seeds:
//! - `everyday_en_v3.json` (524 words, 2,096 sentences) verified against `everyday_en_v3.manifest.json`
//! - `ngsl_1_2_stats.csv` (2,809 lemmas), `en_top_10000.txt` (10,000 ranks), `en_pt_word_translations_sample.tsv`
//! - 18 `can-do` competencies + 16 prerequisite edges
//! - `starter_readings_en_v1.json` (6 graded `i+1` readings)
//! - 8 built-in conversation/study missions
//! - Default local profile (`eliseu`) if zero profiles exist

use std::collections::HashMap;
use std::path::Path;

use rusqlite::params;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use wb_core::pedagogy::ENGLISH_CORE_SKILLS;

use crate::db::{now_iso, Database};
use crate::error::{Result, StorageError};

/// Summary returned by [`seed_from_dir`] showing newly inserted counts vs totals.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SeedReport {
    pub everyday_sha256: String,
    pub words_seeded: usize,
    pub words_total: usize,
    pub sentences_seeded: usize,
    pub sentences_total: usize,
    pub ngsl_loaded: usize,
    pub frequency_ranks_seeded: usize,
    pub frequency_ranks_total: usize,
    pub competencies_seeded: usize,
    pub competencies_total: usize,
    pub prerequisite_edges_seeded: usize,
    pub prerequisite_edges_total: usize,
    pub readings_seeded: usize,
    pub readings_total: usize,
    pub missions_seeded: usize,
    pub missions_total: usize,
    pub default_profile_created: bool,
}

#[derive(Debug, Deserialize)]
struct EverydayManifest {
    artifact: String,
    sha256: String,
    content_version: String,
}

#[derive(Debug, Deserialize)]
struct EverydayPack {
    content_version: String,
    words: Vec<EverydayWord>,
}

#[derive(Debug, Deserialize)]
struct EverydayWord {
    word: String,
    part_of_speech: String,
    word_translation: String,
    sentences: Vec<EverydaySentence>,
}

#[derive(Debug, Deserialize)]
struct EverydaySentence {
    text: String,
    translation: String,
    domain: String,
    cefr: String,
}

#[derive(Debug, Deserialize)]
struct StarterReadingsPack {
    version: String,
    readings: Vec<StarterReading>,
}

#[derive(Debug, Deserialize)]
struct StarterReading {
    id: String,
    title: String,
    cefr_level: String,
    domain: String,
    body: String,
    glossary: serde_json::Value,
}

#[derive(Debug, Clone)]
struct NgslEntry {
    rank: i64,
    band: i64,
    sfi: f64,
}

struct BuiltinMissionDef {
    id: &'static str,
    slug: &'static str,
    title: &'static str,
    description: &'static str,
    cefr_level: &'static str,
    domain: &'static str,
    total_steps: i64,
    target_lemmas: &'static [&'static str],
}

/// 8 built-in communicative missions.
const BUILTIN_MISSIONS: &[BuiltinMissionDef] = &[
    BuiltinMissionDef {
        id: "mission-work-standup",
        slug: "work-standup",
        title: "Daily Standup Clarity",
        description: "Report yesterday's progress, today's plan, and blockers concisely.",
        cefr_level: "A2",
        domain: "work_standup",
        total_steps: 5,
        target_lemmas: &["update", "plan", "review", "finish", "problem"],
    },
    BuiltinMissionDef {
        id: "mission-daily-routine",
        slug: "daily-routine",
        title: "Morning & Everyday Routine",
        description: "Describe your daily habits, times, and simple schedules naturally.",
        cefr_level: "A1",
        domain: "daily_routine",
        total_steps: 4,
        target_lemmas: &["morning", "coffee", "work", "home", "time"],
    },
    BuiltinMissionDef {
        id: "mission-cafe-order",
        slug: "cafe-order",
        title: "Ordering at a Cafe",
        description: "Ask for food and drinks politely, clarify sizes, and pay the bill.",
        cefr_level: "A1",
        domain: "food",
        total_steps: 4,
        target_lemmas: &["order", "water", "bread", "price", "please"],
    },
    BuiltinMissionDef {
        id: "mission-travel-airport",
        slug: "travel-airport",
        title: "Handling a Flight Delay",
        description: "Ask for gate updates, rebook connections, and notify your hotel.",
        cefr_level: "A2",
        domain: "travel",
        total_steps: 5,
        target_lemmas: &["flight", "time", "wait", "check", "room"],
    },
    BuiltinMissionDef {
        id: "mission-city-directions",
        slug: "city-directions",
        title: "Navigating the Neighborhood",
        description: "Ask for and give clear directions to local places and transit stops.",
        cefr_level: "A1",
        domain: "city_life",
        total_steps: 4,
        target_lemmas: &["street", "near", "walk", "turn", "left"],
    },
    BuiltinMissionDef {
        id: "mission-health-sleep",
        slug: "health-sleep",
        title: "Talking About Health & Habits",
        description: "Explain symptoms, energy levels, and healthy routines clearly.",
        cefr_level: "B1",
        domain: "health",
        total_steps: 5,
        target_lemmas: &["sleep", "feel", "rest", "better", "habit"],
    },
    BuiltinMissionDef {
        id: "mission-client-demo",
        slug: "client-demo",
        title: "Walking Through a Product Demo",
        description: "Present a feature step-by-step and answer clarifying questions.",
        cefr_level: "B1",
        domain: "work",
        total_steps: 5,
        target_lemmas: &["show", "change", "result", "question", "next"],
    },
    BuiltinMissionDef {
        id: "mission-small-talk",
        slug: "small-talk",
        title: "Friendly Weekend Catch-Up",
        description: "Start a relaxed conversation and ask natural follow-up questions.",
        cefr_level: "A2",
        domain: "social",
        total_steps: 4,
        target_lemmas: &["weekend", "weather", "friend", "visit", "good"],
    },
];

/// Compute lowercase hex SHA-256 of raw bytes.
pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(digest.len() * 2);
    for b in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

/// Idempotently seed all local content packs, frequency lists, competencies, starter readings,
/// missions, and the default `eliseu` profile from `data_dir`.
///
/// Fails closed if `everyday_en_v3.json` does not match the SHA-256 recorded in
/// `everyday_en_v3.manifest.json`.
pub fn seed_from_dir(db: &Database, data_dir: &Path) -> Result<SeedReport> {
    // 1. Fail-closed SHA-256 verification of everyday_en_v3.json against its manifest.
    let manifest_path = data_dir.join("everyday_en_v3.manifest.json");
    let manifest_bytes = std::fs::read(&manifest_path)?;
    let manifest: EverydayManifest = serde_json::from_slice(&manifest_bytes)?;

    let everyday_path = data_dir.join(&manifest.artifact);
    let everyday_bytes = std::fs::read(&everyday_path)?;
    let actual_sha256 = sha256_hex(&everyday_bytes);
    let expected_sha256 = manifest.sha256.trim().to_ascii_lowercase();
    if actual_sha256 != expected_sha256 {
        return Err(StorageError::ChecksumMismatch {
            artifact: manifest.artifact,
            expected: expected_sha256,
            actual: actual_sha256,
        });
    }
    let everyday_pack: EverydayPack = serde_json::from_slice(&everyday_bytes)?;

    // 2. Load auxiliary frequency & translation datasets.
    let ngsl_bytes = std::fs::read(data_dir.join("ngsl_1_2_stats.csv"))?;
    let ngsl_sha256 = sha256_hex(&ngsl_bytes);
    let ngsl_map = parse_ngsl_csv(&String::from_utf8_lossy(&ngsl_bytes));

    let top10k_bytes = std::fs::read(data_dir.join("en_top_10000.txt"))?;
    let top10k_sha256 = sha256_hex(&top10k_bytes);
    let top10k_rows = parse_top_10000(&String::from_utf8_lossy(&top10k_bytes));

    let tsv_bytes = std::fs::read(data_dir.join("en_pt_word_translations_sample.tsv"))?;
    let pt_samples = parse_pt_sample_tsv(&String::from_utf8_lossy(&tsv_bytes));

    let readings_bytes = std::fs::read(data_dir.join("starter_readings_en_v1.json"))?;
    let readings_sha256 = sha256_hex(&readings_bytes);
    let readings_pack: StarterReadingsPack = serde_json::from_slice(&readings_bytes)?;

    // Build quick lookup of word -> top-10k rank for enriching lexicon_entries.
    let mut rank_by_word: HashMap<String, i64> = HashMap::with_capacity(top10k_rows.len());
    for (rank, word, _) in &top10k_rows {
        rank_by_word.entry(word.clone()).or_insert(*rank);
    }

    let now = now_iso();
    let mut report = SeedReport {
        everyday_sha256: actual_sha256.clone(),
        ngsl_loaded: ngsl_map.len(),
        ..Default::default()
    };

    db.with_tx(|tx| {
        // A. Seed frequency_ranks (10,000 ranks).
        {
            let mut stmt = tx.prepare(
                "INSERT OR IGNORE INTO frequency_ranks
                 (rank, word, corpus_count, ngsl_rank, ngsl_band, ngsl_sfi, pt_gloss_sample)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            )?;
            for (rank, word, count) in &top10k_rows {
                let ngsl = ngsl_map.get(word.as_str());
                let pt_sample = pt_samples.get(word.as_str()).map(String::as_str);
                let inserted = stmt.execute(params![
                    rank,
                    word,
                    count,
                    ngsl.map(|n| n.rank),
                    ngsl.map(|n| n.band),
                    ngsl.map(|n| n.sfi),
                    pt_sample,
                ])?;
                report.frequency_ranks_seeded += inserted;
            }
        }

        // B. Seed lexicon_entries (524 words) + sentences (2,096 sentences).
        {
            let mut lex_stmt = tx.prepare(
                "INSERT OR IGNORE INTO lexicon_entries
                 (id, lemma, display_text, pos, cefr_level, frequency_rank, ngsl_band, ipa,
                  pt_br_gloss, definition_en, domain, example_en, example_pt, source, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            )?;
            let mut sent_stmt = tx.prepare(
                "INSERT OR IGNORE INTO sentences
                 (id, lexicon_entry_id, reading_id, text_en, text_pt, cloze_target,
                  cefr_level, domain, audio_hash, source, created_at)
                 VALUES (?1, ?2, NULL, ?3, ?4, ?5, ?6, ?7, NULL, 'curated', ?8)",
            )?;

            for (w_idx, entry) in everyday_pack.words.iter().enumerate() {
                let lemma_lower = entry.word.trim().to_ascii_lowercase();
                let lex_id = format!("lex-en-{:04}-{}", w_idx + 1, slugify(&lemma_lower));
                let first_sent = entry.sentences.first();
                let cefr = first_sent.map(|s| s.cefr.as_str()).unwrap_or("A1");
                let domain = first_sent.map(|s| s.domain.as_str()).unwrap_or("general");
                let example_en = first_sent.map(|s| s.text.as_str()).unwrap_or("");
                let example_pt = first_sent.map(|s| s.translation.as_str()).unwrap_or("");
                let freq_rank = rank_by_word.get(&lemma_lower).copied();
                let ngsl_band = ngsl_map.get(&lemma_lower).map(|n| n.band);
                let definition_en = format!(
                    "Everyday {} ({})",
                    entry.part_of_speech.trim(),
                    entry.word_translation.trim()
                );

                let inserted_word = lex_stmt.execute(params![
                    lex_id,
                    lemma_lower,
                    entry.word.trim(),
                    entry.part_of_speech.trim(),
                    cefr,
                    freq_rank,
                    ngsl_band,
                    entry.word_translation.trim(),
                    definition_en,
                    domain,
                    example_en,
                    example_pt,
                    everyday_pack.content_version,
                    now,
                ])?;
                report.words_seeded += inserted_word;

                for (s_idx, sent) in entry.sentences.iter().enumerate() {
                    let sent_id = format!("sent-en-{:04}-{:02}", w_idx + 1, s_idx + 1);
                    let cloze_target = extract_cloze_target(&sent.text, entry.word.trim());
                    let inserted_sent = sent_stmt.execute(params![
                        sent_id,
                        lex_id,
                        sent.text.trim(),
                        sent.translation.trim(),
                        cloze_target,
                        sent.cefr.trim(),
                        sent.domain.trim(),
                        now,
                    ])?;
                    report.sentences_seeded += inserted_sent;
                }
            }
        }

        // C. Seed 18 competencies + 16 prerequisite edges from `wb_core::pedagogy::ENGLISH_CORE_SKILLS`.
        {
            let mut comp_stmt = tx.prepare(
                "INSERT OR IGNORE INTO competencies
                 (code, language_code, name, description, cefr_level, modality,
                  can_do_descriptor, concept_tags_json, parent_code, sequence)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            )?;
            for comp in &ENGLISH_CORE_SKILLS {
                let tags_json = serde_json::to_string(comp.concept_tags)?;
                let inserted = comp_stmt.execute(params![
                    comp.code,
                    comp.language_code,
                    comp.name,
                    comp.description,
                    comp.framework_level,
                    comp.modality,
                    comp.can_do_descriptor,
                    tags_json,
                    comp.parent_code,
                    i64::from(comp.sequence),
                ])?;
                report.competencies_seeded += inserted;
            }

            let mut edge_stmt = tx.prepare(
                "INSERT OR IGNORE INTO competency_prerequisites
                 (skill_code, prerequisite_code, recommended_mastery)
                 VALUES (?1, ?2, 0.65)",
            )?;
            for comp in &ENGLISH_CORE_SKILLS {
                for prereq in comp.prerequisite_codes {
                    let inserted = edge_stmt.execute(params![comp.code, prereq])?;
                    report.prerequisite_edges_seeded += inserted;
                }
            }
        }

        // D. Seed 6 starter readings.
        {
            let mut read_stmt = tx.prepare(
                "INSERT OR IGNORE INTO readings
                 (id, profile_id, title, cefr_level, domain, body, glossary_json,
                  word_count, source, created_at, updated_at)
                 VALUES (?1, NULL, ?2, ?3, ?4, ?5, ?6, ?7, 'starter', ?8, ?8)",
            )?;
            for reading in &readings_pack.readings {
                let glossary_json = serde_json::to_string(&reading.glossary)?;
                let word_count = reading.body.split_whitespace().count() as i64;
                let inserted = read_stmt.execute(params![
                    reading.id,
                    reading.title,
                    reading.cefr_level,
                    reading.domain,
                    reading.body,
                    glossary_json,
                    word_count,
                    now,
                ])?;
                report.readings_seeded += inserted;
            }
        }

        // E. Seed 8 built-in missions.
        {
            let mut mission_stmt = tx.prepare(
                "INSERT OR IGNORE INTO missions
                 (id, slug, title, description, cefr_level, domain, goal_json,
                  target_lemmas_json, is_custom, profile_id, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0, NULL, ?9)",
            )?;
            for m in BUILTIN_MISSIONS {
                let goal_json = serde_json::json!({ "total_steps": m.total_steps }).to_string();
                let lemmas_json = serde_json::to_string(m.target_lemmas)?;
                let inserted = mission_stmt.execute(params![
                    m.id,
                    m.slug,
                    m.title,
                    m.description,
                    m.cefr_level,
                    m.domain,
                    goal_json,
                    lemmas_json,
                    now,
                ])?;
                report.missions_seeded += inserted;
            }
        }

        // F. Record installed content packs.
        {
            let mut pack_stmt = tx.prepare(
                "INSERT OR IGNORE INTO content_packs
                 (id, name, version, artifact, sha256, item_count, installed_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            )?;
            pack_stmt.execute(params![
                "pack-everyday-en-v3",
                "Everyday English Core",
                manifest.content_version,
                manifest.artifact,
                actual_sha256,
                everyday_pack.words.len() as i64,
                now,
            ])?;
            pack_stmt.execute(params![
                "pack-starter-readings-en-v1",
                "Starter i+1 Graded Readings",
                readings_pack.version,
                "starter_readings_en_v1.json",
                readings_sha256,
                readings_pack.readings.len() as i64,
                now,
            ])?;
            pack_stmt.execute(params![
                "pack-ngsl-1.2",
                "New General Service List 1.2",
                "1.2",
                "ngsl_1_2_stats.csv",
                ngsl_sha256,
                ngsl_map.len() as i64,
                now,
            ])?;
            pack_stmt.execute(params![
                "pack-en-top-10000",
                "OpenSubtitles EN Top 10,000",
                "2018",
                "en_top_10000.txt",
                top10k_sha256,
                top10k_rows.len() as i64,
                now,
            ])?;
        }

        // G. Auto-create default local profile `eliseu` if zero profiles exist.
        let profile_count: i64 =
            tx.query_row("SELECT COUNT(*) FROM profiles", [], |row| row.get(0))?;
        if profile_count == 0 {
            tx.execute(
                "INSERT INTO profiles
                 (id, name, native_lang, target_lang, cefr_target, daily_new_limit,
                  daily_review_limit, desired_retention, active_mission_id, intensity,
                  theme, is_active, created_at, updated_at)
                 VALUES ('prof-eliseu', 'eliseu', 'pt-BR', 'en', 'B1', 15, 100, 0.90,
                         'mission-work-standup', 'balanced', 'parchment', 1, ?1, ?1)",
                [&now],
            )?;
            report.default_profile_created = true;
        }

        // H. Query exact totals for verification.
        report.words_total =
            tx.query_row("SELECT COUNT(*) FROM lexicon_entries", [], |r| r.get::<_, i64>(0))?
                as usize;
        report.sentences_total =
            tx.query_row("SELECT COUNT(*) FROM sentences", [], |r| r.get::<_, i64>(0))? as usize;
        report.frequency_ranks_total = tx.query_row(
            "SELECT COUNT(*) FROM frequency_ranks",
            [],
            |r| r.get::<_, i64>(0),
        )? as usize;
        report.competencies_total =
            tx.query_row("SELECT COUNT(*) FROM competencies", [], |r| r.get::<_, i64>(0))?
                as usize;
        report.prerequisite_edges_total = tx.query_row(
            "SELECT COUNT(*) FROM competency_prerequisites",
            [],
            |r| r.get::<_, i64>(0),
        )? as usize;
        report.readings_total =
            tx.query_row("SELECT COUNT(*) FROM readings WHERE source = 'starter'", [], |r| {
                r.get::<_, i64>(0)
            })? as usize;
        report.missions_total =
            tx.query_row("SELECT COUNT(*) FROM missions WHERE is_custom = 0", [], |r| {
                r.get::<_, i64>(0)
            })? as usize;

        Ok(())
    })?;

    Ok(report)
}

fn parse_ngsl_csv(content: &str) -> HashMap<String, NgslEntry> {
    let mut map = HashMap::new();
    for (idx, line) in content.lines().enumerate() {
        let trimmed = line.trim();
        if trimmed.is_empty() || idx == 0 {
            continue;
        }
        let mut parts = trimmed.split(',');
        let Some(lemma) = parts.next() else {
            continue;
        };
        let Some(rank_str) = parts.next() else {
            continue;
        };
        let Some(sfi_str) = parts.next() else {
            continue;
        };
        if let (Ok(rank), Ok(sfi)) = (rank_str.trim().parse::<i64>(), sfi_str.trim().parse::<f64>())
        {
            let band = match rank {
                1..=500 => 1,
                501..=1000 => 2,
                1001..=2000 => 3,
                _ => 4,
            };
            map.insert(
                lemma.trim().to_ascii_lowercase(),
                NgslEntry { rank, band, sfi },
            );
        }
    }
    map
}

fn parse_top_10000(content: &str) -> Vec<(i64, String, i64)> {
    let mut out = Vec::with_capacity(10_000);
    for line in content.lines() {
        let mut parts = line.split_whitespace();
        let Some(rank_str) = parts.next() else {
            continue;
        };
        let Some(word) = parts.next() else {
            continue;
        };
        let count = parts
            .next()
            .and_then(|c| c.parse::<i64>().ok())
            .unwrap_or(0);
        if let Ok(rank) = rank_str.parse::<i64>() {
            out.push((rank, word.to_ascii_lowercase(), count));
        }
    }
    out
}

fn parse_pt_sample_tsv(content: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 2 {
            continue;
        }
        let word = cols[0].trim().to_ascii_lowercase();
        if word.is_empty() {
            continue;
        }
        // Some lines have an extra tab before the gloss; pick the first non-empty field
        // before the last column (part of speech).
        let gloss = if cols.len() >= 3 {
            cols[1..cols.len() - 1]
                .iter()
                .map(|s| s.trim())
                .find(|s| !s.is_empty())
        } else {
            Some(cols[1].trim()).filter(|s| !s.is_empty())
        };
        if let Some(gloss) = gloss {
            map.entry(word).or_insert_with(|| gloss.to_string());
        }
    }
    map
}

fn slugify(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut prev_dash = false;
    for ch in input.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    out.trim_end_matches('-').to_string()
}

fn extract_cloze_target(sentence: &str, lemma: &str) -> String {
    let target_lower = lemma.to_ascii_lowercase();
    for raw_token in sentence.split_whitespace() {
        let cleaned = raw_token.trim_matches(|c: char| !c.is_alphanumeric() && c != '\'' && c != '-');
        if cleaned.to_ascii_lowercase() == target_lower {
            return cleaned.to_string();
        }
    }
    lemma.to_string()
}
