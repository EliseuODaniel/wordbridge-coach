//! Content pack loaders & deterministic validators for:
//! - `data/everyday_en_v3.json` + SHA-256 verification against `everyday_en_v3.manifest.json`
//! - `data/ngsl_1_2_stats.csv`
//! - `data/en_top_10000.txt`
//! - `data/starter_readings_en_v1.json`
//! - Cloze sentence invariants (5-16 words, exact target match, non-empty PT-BR, no placeholders).

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use thiserror::Error;

/// Errors returned when loading or validating content artifacts.
#[derive(Debug, Error)]
pub enum ContentError {
    #[error("I/O error reading {path}: {source}")]
    Io {
        path: String,
        #[source]
        source: std::io::Error,
    },
    #[error("JSON parse error in {path}: {source}")]
    Json {
        path: String,
        #[source]
        source: serde_json::Error,
    },
    #[error("SHA-256 mismatch for {artifact}: expected {expected}, actual {actual}")]
    HashMismatch {
        artifact: String,
        expected: String,
        actual: String,
    },
    #[error("content validation failed: {0}")]
    Validation(String),
}

/// Manifest schema for `data/everyday_en_v3.manifest.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ContentPackManifest {
    pub manifest_version: String,
    pub artifact: String,
    pub sha256: String,
    pub content_version: String,
    pub language: String,
    pub generated_at: String,
    pub word_count: usize,
    pub sentence_count: usize,
    pub curriculum_rank_coverage: Option<usize>,
}

/// Single curated sentence inside `everyday_en_v3.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EverydaySentence {
    pub text: String,
    pub translation: String,
    pub domain: String,
    pub cefr: String,
}

/// Single word entry inside `everyday_en_v3.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EverydayWord {
    pub word: String,
    pub part_of_speech: String,
    pub word_translation: String,
    pub sentences: Vec<EverydaySentence>,
}

/// Full `everyday_en_v3.json` pack.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EverydayPack {
    pub content_version: String,
    pub language: String,
    pub generated_at: String,
    pub words: Vec<EverydayWord>,
}

/// Single row from `data/ngsl_1_2_stats.csv`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NgslEntry {
    pub lemma: String,
    pub sfi_rank: u32,
    pub sfi: f64,
    pub adjusted_freq_per_million: u32,
}

/// Single row from `data/en_top_10000.txt`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TopWordEntry {
    pub rank: u32,
    pub word: String,
    pub count: u64,
}

/// Single starter reading passage from `data/starter_readings_en_v1.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StarterReading {
    pub id: String,
    pub title: String,
    pub cefr_level: String,
    pub domain: String,
    pub body: String,
    pub glossary: BTreeMap<String, String>,
}

/// Full `data/starter_readings_en_v1.json` pack.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StarterReadingsPack {
    pub version: String,
    pub readings: Vec<StarterReading>,
}

/// Computes lowercase hex SHA-256 digest of raw bytes.
pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

/// Loads `everyday_en_v3.json` with fail-closed SHA-256 verification against its manifest.
pub fn load_everyday_pack_verified(
    pack_path: &Path,
    manifest_path: &Path,
) -> Result<(EverydayPack, ContentPackManifest), ContentError> {
    let manifest_raw = fs::read_to_string(manifest_path).map_err(|source| ContentError::Io {
        path: manifest_path.display().to_string(),
        source,
    })?;
    let manifest: ContentPackManifest =
        serde_json::from_str(&manifest_raw).map_err(|source| ContentError::Json {
            path: manifest_path.display().to_string(),
            source,
        })?;

    let pack_bytes = fs::read(pack_path).map_err(|source| ContentError::Io {
        path: pack_path.display().to_string(),
        source,
    })?;
    let actual_hash = sha256_hex(&pack_bytes);
    if !actual_hash.eq_ignore_ascii_case(&manifest.sha256) {
        return Err(ContentError::HashMismatch {
            artifact: manifest.artifact,
            expected: manifest.sha256,
            actual: actual_hash,
        });
    }

    let pack: EverydayPack =
        serde_json::from_slice(&pack_bytes).map_err(|source| ContentError::Json {
            path: pack_path.display().to_string(),
            source,
        })?;

    if pack.words.len() != manifest.word_count {
        return Err(ContentError::Validation(format!(
            "word_count mismatch: manifest={}, pack={}",
            manifest.word_count,
            pack.words.len()
        )));
    }
    let total_sentences: usize = pack.words.iter().map(|w| w.sentences.len()).sum();
    if total_sentences != manifest.sentence_count {
        return Err(ContentError::Validation(format!(
            "sentence_count mismatch: manifest={}, pack={total_sentences}",
            manifest.sentence_count
        )));
    }

    Ok((pack, manifest))
}

/// Loads `data/ngsl_1_2_stats.csv`.
pub fn load_ngsl_stats(path: &Path) -> Result<Vec<NgslEntry>, ContentError> {
    let raw = fs::read_to_string(path).map_err(|source| ContentError::Io {
        path: path.display().to_string(),
        source,
    })?;
    let mut entries = Vec::with_capacity(2810);
    for (idx, line) in raw.lines().enumerate() {
        let trimmed = line.trim();
        if trimmed.is_empty() || idx == 0 {
            continue;
        }
        let cols: Vec<&str> = trimmed.split(',').collect();
        if cols.len() < 4 {
            return Err(ContentError::Validation(format!(
                "invalid NGSL CSV row at line {}: {trimmed}",
                idx + 1
            )));
        }
        let lemma = cols[0].trim().to_ascii_lowercase();
        let sfi_rank: u32 = cols[1].trim().parse().map_err(|_| {
            ContentError::Validation(format!("invalid SFI rank at line {}", idx + 1))
        })?;
        let sfi: f64 = cols[2]
            .trim()
            .parse()
            .map_err(|_| ContentError::Validation(format!("invalid SFI at line {}", idx + 1)))?;
        let adjusted_freq_per_million: u32 = cols[3].trim().parse().map_err(|_| {
            ContentError::Validation(format!("invalid frequency at line {}", idx + 1))
        })?;
        entries.push(NgslEntry {
            lemma,
            sfi_rank,
            sfi,
            adjusted_freq_per_million,
        });
    }
    Ok(entries)
}

/// Loads `data/en_top_10000.txt`.
pub fn load_top_10000(path: &Path) -> Result<Vec<TopWordEntry>, ContentError> {
    let raw = fs::read_to_string(path).map_err(|source| ContentError::Io {
        path: path.display().to_string(),
        source,
    })?;
    let mut entries = Vec::with_capacity(10_000);
    for (idx, line) in raw.lines().enumerate() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let parts: Vec<&str> = trimmed.split_whitespace().collect();
        if parts.len() < 3 {
            return Err(ContentError::Validation(format!(
                "invalid en_top_10000 row at line {}: {trimmed}",
                idx + 1
            )));
        }
        let rank: u32 = parts[0]
            .parse()
            .map_err(|_| ContentError::Validation(format!("invalid rank at line {}", idx + 1)))?;
        let word = parts[1].to_ascii_lowercase();
        let count: u64 = parts[2]
            .parse()
            .map_err(|_| ContentError::Validation(format!("invalid count at line {}", idx + 1)))?;
        entries.push(TopWordEntry { rank, word, count });
    }
    Ok(entries)
}

/// Loads `data/starter_readings_en_v1.json`.
pub fn load_starter_readings(path: &Path) -> Result<StarterReadingsPack, ContentError> {
    let raw = fs::read_to_string(path).map_err(|source| ContentError::Io {
        path: path.display().to_string(),
        source,
    })?;
    let pack: StarterReadingsPack =
        serde_json::from_str(&raw).map_err(|source| ContentError::Json {
            path: path.display().to_string(),
            source,
        })?;
    if pack.readings.is_empty() {
        return Err(ContentError::Validation(
            "starter readings pack contains no readings".to_string(),
        ));
    }
    Ok(pack)
}

/// Validates cloze sentence invariants:
/// 1. 5..=16 words in `text_en`
/// 2. Exact case-insensitive word-level match of `target_word` in `text_en`
/// 3. Non-empty `translation_pt`
/// 4. No placeholder markers (`___`, `[...]`, `TODO`, `TBD`, `{{`, `}}`, `placeholder`)
pub fn validate_cloze_sentence(
    target_word: &str,
    text_en: &str,
    translation_pt: &str,
) -> Result<(), Vec<String>> {
    let mut errors = Vec::new();
    let trimmed_en = text_en.trim();
    let trimmed_pt = translation_pt.trim();
    let target_norm = target_word.trim().to_ascii_lowercase();

    let words: Vec<&str> = trimmed_en.split_whitespace().collect();
    if !(5..=16).contains(&words.len()) {
        errors.push(format!(
            "word count {} outside allowed range 5..=16",
            words.len()
        ));
    }

    if trimmed_pt.is_empty() {
        errors.push("translation_pt must be non-empty".to_string());
    }

    let combined_lower = format!(
        "{} {}",
        trimmed_en.to_ascii_lowercase(),
        trimmed_pt.to_ascii_lowercase()
    );
    for forbidden in ["___", "todo", "tbd", "{{", "}}", "placeholder", "[...]"] {
        if combined_lower.contains(forbidden) {
            errors.push(format!("contains forbidden placeholder '{forbidden}'"));
        }
    }

    if target_norm.is_empty() {
        errors.push("target_word must be non-empty".to_string());
    } else {
        let target_tokens: Vec<String> = target_norm
            .split_whitespace()
            .map(strip_word_edges)
            .filter(|s| !s.is_empty())
            .collect();
        let sentence_tokens: Vec<String> = words
            .iter()
            .map(|w| strip_word_edges(&w.to_ascii_lowercase()))
            .filter(|s| !s.is_empty())
            .collect();

        let matched = if target_tokens.len() == 1 {
            sentence_tokens.iter().any(|t| t == &target_tokens[0])
        } else if !target_tokens.is_empty() && sentence_tokens.len() >= target_tokens.len() {
            sentence_tokens
                .windows(target_tokens.len())
                .any(|w| w == target_tokens.as_slice())
        } else {
            false
        };

        if !matched {
            errors.push(format!(
                "exact target '{target_word}' not found in sentence '{trimmed_en}'"
            ));
        }
    }

    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors)
    }
}

fn strip_word_edges(token: &str) -> String {
    token
        .trim_matches(|c: char| !c.is_alphanumeric() && c != '\'')
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn data_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("data")
    }

    #[test]
    fn loads_and_verifies_all_real_data_files() {
        let dir = data_dir();
        let (pack, manifest) = load_everyday_pack_verified(
            &dir.join("everyday_en_v3.json"),
            &dir.join("everyday_en_v3.manifest.json"),
        )
        .expect("everyday_en_v3 must pass SHA-256 and counts verification");
        assert_eq!(pack.words.len(), manifest.word_count);
        assert_eq!(pack.words.len(), 524);

        let ngsl = load_ngsl_stats(&dir.join("ngsl_1_2_stats.csv")).expect("ngsl CSV loads");
        assert!(ngsl.len() >= 2800);
        assert_eq!(ngsl[0].lemma, "the");

        let top = load_top_10000(&dir.join("en_top_10000.txt")).expect("top 10000 loads");
        assert_eq!(top.len(), 10_000);
        assert_eq!(top[0].word, "you");

        let readings = load_starter_readings(&dir.join("starter_readings_en_v1.json"))
            .expect("starter readings load");
        assert!(!readings.readings.is_empty());
    }

    #[test]
    fn cloze_validator_enforces_all_invariants() {
        assert!(validate_cloze_sentence(
            "good",
            "This soup is good with fresh bread.",
            "Esta sopa é boa com pão fresco."
        )
        .is_ok());

        // Too short (<5 words)
        assert!(validate_cloze_sentence("good", "Soup is good.", "Sopa é boa.").is_err());

        // Missing target word
        assert!(validate_cloze_sentence(
            "schedule",
            "This soup is good with fresh bread.",
            "Esta sopa é boa com pão fresco."
        )
        .is_err());

        // Empty PT-BR translation
        assert!(validate_cloze_sentence(
            "good",
            "This soup is good with fresh bread.",
            "   "
        )
        .is_err());

        // Placeholder detected
        assert!(validate_cloze_sentence(
            "good",
            "This soup is good with ___ bread.",
            "Esta sopa é boa com pão."
        )
        .is_err());
    }

    #[test]
    fn hash_mismatch_fails_closed() {
        let dir = data_dir();
        let bad_manifest = std::env::temp_dir().join("wb_core_bad_manifest_test.json");
        let manifest_content = r#"{
            "manifest_version": "wordbridge-content-pack-v1",
            "artifact": "everyday_en_v3.json",
            "sha256": "0000000000000000000000000000000000000000000000000000000000000000",
            "content_version": "everyday-en-v3",
            "language": "en",
            "generated_at": "2026-08-28",
            "word_count": 524,
            "sentence_count": 2096
        }"#;
        fs::write(&bad_manifest, manifest_content).unwrap();
        let res = load_everyday_pack_verified(&dir.join("everyday_en_v3.json"), &bad_manifest);
        let _ = fs::remove_file(&bad_manifest);
        assert!(matches!(res, Err(ContentError::HashMismatch { .. })));
    }
}
