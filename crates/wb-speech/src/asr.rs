//! Offline Automatic Speech Recognition (ASR) adapter with strict border guards,
//! zero audio retention (RAII cleanup), word-level alignment, and TextPA evidence builder.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::process::Command;
use tokio::sync::Semaphore;

use crate::error::{SpeechError, SpeechResult};
use crate::setup::{default_bin_dir, default_models_dir, find_binary, find_whisper_model};

/// Strict maximum accepted audio payload size (8 MiB).
pub const MAX_AUDIO_BYTES: usize = 8 * 1024 * 1024;

/// Strict maximum accepted audio duration (30 seconds).
pub const MAX_AUDIO_DURATION_SECS: f32 = 30.0;

/// Subprocess timeout for a single local whisper transcription.
const ASR_TIMEOUT_SECS: u64 = 60;

/// Allowlisted audio media types accepted by the ASR boundary.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AllowedAudioMime {
    Wav,
    Webm,
    Ogg,
    Mpeg,
}

impl AllowedAudioMime {
    /// Canonical MIME string.
    pub fn as_str(self) -> &'static str {
        match self {
            AllowedAudioMime::Wav => "audio/wav",
            AllowedAudioMime::Webm => "audio/webm",
            AllowedAudioMime::Ogg => "audio/ogg",
            AllowedAudioMime::Mpeg => "audio/mpeg",
        }
    }

    /// File extension used for the ephemeral audio file.
    pub fn extension(self) -> &'static str {
        match self {
            AllowedAudioMime::Wav => "wav",
            AllowedAudioMime::Webm => "webm",
            AllowedAudioMime::Ogg => "ogg",
            AllowedAudioMime::Mpeg => "mp3",
        }
    }
}

/// Parses and validates a declared Content-Type / MIME header against the strict allowlist.
/// Optional MIME parameters (e.g. `audio/webm;codecs=opus`) are stripped before matching.
pub fn parse_allowed_mime(raw: &str) -> SpeechResult<AllowedAudioMime> {
    let base = raw
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    match base.as_str() {
        "audio/wav" => Ok(AllowedAudioMime::Wav),
        "audio/webm" => Ok(AllowedAudioMime::Webm),
        "audio/ogg" => Ok(AllowedAudioMime::Ogg),
        "audio/mpeg" => Ok(AllowedAudioMime::Mpeg),
        _ => Err(SpeechError::UnsupportedMediaType(raw.to_string())),
    }
}

/// Verifies magic bytes match the declared allowlisted media type to prevent content spoofing.
pub fn verify_magic_bytes(mime: AllowedAudioMime, bytes: &[u8]) -> SpeechResult<()> {
    let valid = match mime {
        AllowedAudioMime::Wav => {
            bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WAVE"
        }
        AllowedAudioMime::Webm => bytes.len() >= 4 && bytes[0..4] == [0x1A, 0x45, 0xDF, 0xA3],
        AllowedAudioMime::Ogg => bytes.len() >= 4 && &bytes[0..4] == b"OggS",
        AllowedAudioMime::Mpeg => {
            let is_id3 = bytes.len() >= 3 && &bytes[0..3] == b"ID3";
            let is_mp3_sync = bytes.len() >= 2
                && bytes[0] == 0xFF
                && (bytes[1] & 0xE0) == 0xE0
                && (bytes[1] & 0x06) != 0x00;
            is_id3 || is_mp3_sync
        }
    };

    if valid {
        Ok(())
    } else {
        Err(SpeechError::MagicBytesMismatch {
            declared: mime.as_str().to_string(),
        })
    }
}

/// Estimates WAV duration in seconds from standard `fmt ` and `data` RIFF chunks.
pub fn estimate_wav_duration_secs(bytes: &[u8]) -> Option<f32> {
    if bytes.len() < 44 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return None;
    }

    let mut offset = 12usize;
    let mut byte_rate: Option<u32> = None;
    let mut data_size: Option<u32> = None;

    while offset + 8 <= bytes.len() {
        let chunk_id = &bytes[offset..offset + 4];
        let chunk_size = u32::from_le_bytes([
            bytes[offset + 4],
            bytes[offset + 5],
            bytes[offset + 6],
            bytes[offset + 7],
        ]);
        let chunk_data_start = offset + 8;

        if chunk_id == b"fmt " && chunk_data_start + 12 <= bytes.len() {
            byte_rate = Some(u32::from_le_bytes([
                bytes[chunk_data_start + 8],
                bytes[chunk_data_start + 9],
                bytes[chunk_data_start + 10],
                bytes[chunk_data_start + 11],
            ]));
        } else if chunk_id == b"data" {
            data_size = Some(chunk_size);
        }

        if let (Some(br), Some(ds)) = (byte_rate, data_size) {
            if br > 0 {
                return Some(ds as f32 / br as f32);
            }
            return None;
        }

        let padded_size = (chunk_size as usize).saturating_add(chunk_size as usize % 2);
        offset = chunk_data_start.saturating_add(padded_size);
    }

    None
}

/// Validates payload size, MIME allowlist, magic bytes, and duration limits.
pub fn validate_audio_upload(
    mime_str: &str,
    bytes: &[u8],
    declared_duration_secs: Option<f32>,
) -> SpeechResult<AllowedAudioMime> {
    if bytes.is_empty() {
        return Err(SpeechError::InvalidInput(
            "audio payload must not be empty".to_string(),
        ));
    }
    if bytes.len() > MAX_AUDIO_BYTES {
        return Err(SpeechError::PayloadTooLarge {
            actual_bytes: bytes.len(),
            max_bytes: MAX_AUDIO_BYTES,
        });
    }

    let mime = parse_allowed_mime(mime_str)?;
    verify_magic_bytes(mime, bytes)?;

    if let Some(dur) = declared_duration_secs {
        if !dur.is_finite() || dur < 0.0 {
            return Err(SpeechError::InvalidInput(
                "declared audio duration must be a finite non-negative number".to_string(),
            ));
        }
        if dur > MAX_AUDIO_DURATION_SECS {
            return Err(SpeechError::DurationTooLong {
                actual_secs: dur,
                max_secs: MAX_AUDIO_DURATION_SECS,
            });
        }
    }

    if mime == AllowedAudioMime::Wav {
        if let Some(parsed_dur) = estimate_wav_duration_secs(bytes) {
            if parsed_dur > MAX_AUDIO_DURATION_SECS {
                return Err(SpeechError::DurationTooLong {
                    actual_secs: parsed_dur,
                    max_secs: MAX_AUDIO_DURATION_SECS,
                });
            }
        }
    }

    Ok(mime)
}

/// RAII ephemeral audio file guard enforcing **zero retention**.
///
/// The backing temp file is unconditionally deleted when this guard is dropped,
/// even on error or panic.
#[derive(Debug)]
pub struct EphemeralAudioFile {
    path: PathBuf,
}

impl EphemeralAudioFile {
    /// Creates an ephemeral temp file containing `bytes` with extension `ext`.
    pub fn create(ext: &str, bytes: &[u8]) -> SpeechResult<Self> {
        let suffix = format!(".{ext}");
        let mut tmp = tempfile::Builder::new()
            .prefix("wb-asr-ephemeral-")
            .suffix(&suffix)
            .tempfile()?;
        std::io::Write::write_all(&mut tmp, bytes)?;
        std::io::Write::flush(&mut tmp)?;
        let path = tmp
            .into_temp_path()
            .keep()
            .map_err(|e| SpeechError::Io(e.error))?;
        Ok(Self { path })
    }

    /// Returns the ephemeral file path while the guard is alive.
    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for EphemeralAudioFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

/// Honest local ASR capabilities payload.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AsrCapabilities {
    pub available: bool,
    pub engine: String,
    pub binary_present: bool,
    pub model_present: bool,
    pub binary_path: Option<String>,
    pub model_path: Option<String>,
    /// Always `false`: whisper.cpp produces text transcripts, not phoneme forced-alignment.
    pub phoneme_scoring: bool,
    /// Always `false`: acoustic prosody is not scored by the server ASR engine.
    pub prosody_scoring: bool,
    /// Always `false`: uploaded audio is never persisted beyond ephemeral transcription.
    pub stored: bool,
    pub max_payload_bytes: usize,
    pub max_duration_secs: f32,
    pub reason: Option<String>,
}

/// Result of local offline transcription.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AsrTranscription {
    pub transcript: String,
    pub engine: String,
    pub stored: bool,
}

/// Local offline ASR engine wrapping `whisper-cli.exe` / `main.exe` with
/// strict validation, concurrency limit = 1, and zero-retention RAII cleanup.
#[derive(Debug, Clone)]
pub struct AsrEngine {
    binary_path: Option<PathBuf>,
    model_path: Option<PathBuf>,
    semaphore: Arc<Semaphore>,
}

impl AsrEngine {
    /// Auto-detects `whisper-cli.exe` / `main.exe` and `ggml-base.bin` across
    /// repo-relative `asr_models/` and `%LOCALAPPDATA%\WordBridgeCoach\{bin,models}`.
    pub fn auto_detect() -> Self {
        Self::with_paths(default_bin_dir(), default_models_dir(), None)
    }

    /// Auto-detects whisper binary and model using explicit search directories.
    pub fn with_paths(
        bin_dir: impl Into<PathBuf>,
        models_dir: impl Into<PathBuf>,
        repo_asr_models_dir: Option<PathBuf>,
    ) -> Self {
        let bin_dir = bin_dir.into();
        let models_dir = models_dir.into();

        let binary_path = find_binary(
            &[bin_dir],
            &["whisper-cli.exe", "main.exe", "whisper-cli"],
        );

        let mut extra_model_dirs = vec![models_dir];
        if let Some(repo_dir) = repo_asr_models_dir {
            extra_model_dirs.insert(0, repo_dir);
        }
        let model_path = find_whisper_model(&extra_model_dirs);

        Self {
            binary_path,
            model_path,
            semaphore: Arc::new(Semaphore::new(1)),
        }
    }

    /// Creates an `AsrEngine` with explicit binary and model paths (useful in tests).
    pub fn with_explicit(binary_path: Option<PathBuf>, model_path: Option<PathBuf>) -> Self {
        Self {
            binary_path,
            model_path,
            semaphore: Arc::new(Semaphore::new(1)),
        }
    }

    /// Returns honest ASR capabilities (explicitly declaring `phoneme_scoring: false`,
    /// `prosody_scoring: false`, and `stored: false`).
    pub fn capabilities(&self) -> AsrCapabilities {
        let binary_present = self
            .binary_path
            .as_ref()
            .is_some_and(|p| p.is_file());
        let model_present = self
            .model_path
            .as_ref()
            .is_some_and(|p| p.is_file());
        let available = binary_present && model_present;

        let reason = if available {
            None
        } else {
            let mut missing = Vec::new();
            if !binary_present {
                missing.push("whisper-cli binary");
            }
            if !model_present {
                missing.push("ggml-base.bin model");
            }
            Some(format!(
                "{} not found; manual transcript fallback enabled",
                missing.join(" and ")
            ))
        };

        AsrCapabilities {
            available,
            engine: "whisper-cli".to_string(),
            binary_present,
            model_present,
            binary_path: self
                .binary_path
                .as_ref()
                .filter(|p| p.is_file())
                .map(|p| p.to_string_lossy().into_owned()),
            model_path: self
                .model_path
                .as_ref()
                .filter(|p| p.is_file())
                .map(|p| p.to_string_lossy().into_owned()),
            phoneme_scoring: false,
            prosody_scoring: false,
            stored: false,
            max_payload_bytes: MAX_AUDIO_BYTES,
            max_duration_secs: MAX_AUDIO_DURATION_SECS,
            reason,
        }
    }

    /// Validates and transcribes raw audio bytes using local whisper.cpp.
    ///
    /// Enforces:
    /// - MIME allowlist + magic-byte verification
    /// - 8 MiB max payload and 30s max duration
    /// - Concurrency limit of 1 via `tokio::sync::Semaphore`
    /// - Zero retention via RAII `EphemeralAudioFile`
    pub async fn transcribe(
        &self,
        mime_str: &str,
        audio_bytes: &[u8],
        language: &str,
        declared_duration_secs: Option<f32>,
    ) -> SpeechResult<AsrTranscription> {
        let mime = validate_audio_upload(mime_str, audio_bytes, declared_duration_secs)?;

        let (binary, model) = match (&self.binary_path, &self.model_path) {
            (Some(b), Some(m)) if b.is_file() && m.is_file() => (b.clone(), m.clone()),
            _ => {
                return Err(SpeechError::AsrUnavailable(
                    self.capabilities()
                        .reason
                        .unwrap_or_else(|| "whisper binary or model not found".to_string()),
                ));
            }
        };

        let _permit = self.semaphore.acquire().await.map_err(|_| {
            SpeechError::TranscriptionFailed("ASR concurrency semaphore closed".to_string())
        })?;

        // Ephemeral file is guaranteed deleted when `_ephemeral` drops at end of scope
        // or on any early error return / panic.
        let ephemeral = EphemeralAudioFile::create(mime.extension(), audio_bytes)?;

        let lang = if language.trim().is_empty() {
            "en"
        } else {
            language.split(['-', '_']).next().unwrap_or("en")
        };

        let mut cmd = Command::new(&binary);
        cmd.arg("-m")
            .arg(&model)
            .arg("-f")
            .arg(ephemeral.path())
            .arg("-l")
            .arg(lang)
            .arg("--no-timestamps")
            .arg("-nt")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let output = tokio::time::timeout(Duration::from_secs(ASR_TIMEOUT_SECS), cmd.output())
            .await
            .map_err(|_| SpeechError::Timeout {
                timeout_secs: ASR_TIMEOUT_SECS,
            })?
            .map_err(|err| {
                SpeechError::TranscriptionFailed(format!("failed to invoke whisper-cli: {err}"))
            })?;

        // Explicitly drop ephemeral audio immediately after subprocess finishes.
        drop(ephemeral);

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(SpeechError::TranscriptionFailed(format!(
                "whisper-cli exited with {}: {}",
                output.status,
                stderr.trim()
            )));
        }

        let raw_stdout = String::from_utf8_lossy(&output.stdout);
        let transcript = raw_stdout
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .collect::<Vec<_>>()
            .join(" ");

        Ok(AsrTranscription {
            transcript,
            engine: "whisper-cli".to_string(),
            stored: false,
        })
    }
}

/// Word-level alignment diff item matching `docs/V2_CONTRACTS.md` Section 2.7.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WordDiff {
    pub expected: Option<String>,
    pub actual: Option<String>,
    /// One of `"ok"`, `"substituted"`, `"omitted"`, `"inserted"`.
    pub status: String,
}

/// Structured alignment metrics between expected text and ASR transcript.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlignmentSummary {
    pub wer: f32,
    pub cer: f32,
    pub pronunciation_score: f32,
    pub matched_words: usize,
    pub substituted_words: usize,
    pub omitted_words: usize,
    pub inserted_words: usize,
    pub word_diffs: Vec<WordDiff>,
}

/// Optional client-side WebAudio acoustic summary (strictly numeric, zero audio bytes).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AcousticSummary {
    pub duration_secs: Option<f32>,
    pub speaking_rate_wpm: Option<f32>,
    pub pause_count: Option<u32>,
    pub voice_ratio: Option<f32>,
    pub pitch_variation_hz: Option<f32>,
}

/// Clean, non-audio structured text evidence for the Adro Assistant (`TextPA` pattern).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextPaEvidence {
    pub pattern: String,
    pub expected_text: String,
    pub transcript: String,
    pub alignment_summary: AlignmentSummary,
    pub acoustic_summary: Option<AcousticSummary>,
    pub stored_audio: bool,
    pub phoneme_scoring: bool,
    pub limitations: Vec<String>,
    pub evidence_text: String,
}

/// Normalizes a phrase into lowercase alphanumeric words for deterministic WER/alignment.
pub fn normalize_words(text: &str) -> Vec<String> {
    text.split_whitespace()
        .filter_map(|raw| {
            let cleaned: String = raw
                .chars()
                .filter(|c| c.is_alphanumeric() || *c == '\'')
                .collect::<String>()
                .trim_matches('\'')
                .to_ascii_lowercase();
            if cleaned.is_empty() {
                None
            } else {
                Some(cleaned)
            }
        })
        .collect()
}

/// Computes deterministic word-level alignment, WER, CER, and recognized clarity score.
pub fn align_transcript(expected_text: &str, transcript: &str) -> AlignmentSummary {
    let ref_words = normalize_words(expected_text);
    let hyp_words = normalize_words(transcript);

    let n = ref_words.len();
    let m = hyp_words.len();

    let mut dp = vec![vec![0usize; m + 1]; n + 1];
    for (i, row) in dp.iter_mut().enumerate().take(n + 1) {
        row[0] = i;
    }
    for (j, cell) in dp[0].iter_mut().enumerate().take(m + 1) {
        *cell = j;
    }
    for i in 1..=n {
        for j in 1..=m {
            let cost = usize::from(ref_words[i - 1] != hyp_words[j - 1]);
            dp[i][j] = (dp[i - 1][j] + 1)
                .min(dp[i][j - 1] + 1)
                .min(dp[i - 1][j - 1] + cost);
        }
    }

    // Backtrack word diffs.
    let mut diffs = Vec::new();
    let (mut i, mut j) = (n, m);
    let (mut matched, mut substituted, mut omitted, mut inserted) = (0, 0, 0, 0);

    while i > 0 || j > 0 {
        if i > 0 && j > 0 && ref_words[i - 1] == hyp_words[j - 1] && dp[i][j] == dp[i - 1][j - 1] {
            matched += 1;
            diffs.push(WordDiff {
                expected: Some(ref_words[i - 1].clone()),
                actual: Some(hyp_words[j - 1].clone()),
                status: "ok".to_string(),
            });
            i -= 1;
            j -= 1;
        } else if i > 0 && j > 0 && dp[i][j] == dp[i - 1][j - 1] + 1 {
            substituted += 1;
            diffs.push(WordDiff {
                expected: Some(ref_words[i - 1].clone()),
                actual: Some(hyp_words[j - 1].clone()),
                status: "substituted".to_string(),
            });
            i -= 1;
            j -= 1;
        } else if i > 0 && dp[i][j] == dp[i - 1][j] + 1 {
            omitted += 1;
            diffs.push(WordDiff {
                expected: Some(ref_words[i - 1].clone()),
                actual: None,
                status: "omitted".to_string(),
            });
            i -= 1;
        } else {
            inserted += 1;
            diffs.push(WordDiff {
                expected: None,
                actual: Some(hyp_words[j - 1].clone()),
                status: "inserted".to_string(),
            });
            j -= 1;
        }
    }
    diffs.reverse();

    let word_edits = dp[n][m];
    let wer = if n == 0 {
        if m == 0 { 0.0 } else { 1.0 }
    } else {
        (word_edits as f32 / n as f32).min(1.0)
    };

    let ref_chars: Vec<char> = ref_words.join(" ").chars().collect();
    let hyp_chars: Vec<char> = hyp_words.join(" ").chars().collect();
    let char_edits = levenshtein_chars(&ref_chars, &hyp_chars);
    let cer = if ref_chars.is_empty() {
        if hyp_chars.is_empty() { 0.0 } else { 1.0 }
    } else {
        (char_edits as f32 / ref_chars.len() as f32).min(1.0)
    };

    let pronunciation_score = (1.0 - wer).clamp(0.0, 1.0);

    AlignmentSummary {
        wer,
        cer,
        pronunciation_score,
        matched_words: matched,
        substituted_words: substituted,
        omitted_words: omitted,
        inserted_words: inserted,
        word_diffs: diffs,
    }
}

fn levenshtein_chars(a: &[char], b: &[char]) -> usize {
    let n = a.len();
    let m = b.len();
    let mut prev: Vec<usize> = (0..=m).collect();
    let mut curr = vec![0usize; m + 1];

    for i in 1..=n {
        curr[0] = i;
        for j in 1..=m {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            curr[j] = (prev[j] + 1).min(curr[j - 1] + 1).min(prev[j - 1] + cost);
        }
        std::mem::swap(&mut prev, &mut curr);
    }
    prev[m]
}

/// Builds clean, non-audio structured text evidence for the Adro Assistant (`TextPA` pattern).
pub fn build_textpa_evidence(
    expected_text: &str,
    transcript: &str,
    alignment_summary: &AlignmentSummary,
    acoustic_summary: Option<&AcousticSummary>,
) -> TextPaEvidence {
    let limitations = vec![
        "ASR transcript-only evidence: no phoneme-level forced alignment or native accent scoring."
            .to_string(),
        "No raw audio bytes are stored or sent to the assistant (stored=false).".to_string(),
    ];

    let mut lines = Vec::new();
    lines.push("[TextPA Evidence — Non-Audio Speech Clarity Summary]".to_string());
    lines.push(format!("Expected: {}", expected_text.trim()));
    lines.push(format!("Recognized transcript: {}", transcript.trim()));
    lines.push(format!(
        "Alignment: clarity={:.0}%, WER={:.2}, CER={:.2} (matched={}, substituted={}, omitted={}, inserted={})",
        alignment_summary.pronunciation_score * 100.0,
        alignment_summary.wer,
        alignment_summary.cer,
        alignment_summary.matched_words,
        alignment_summary.substituted_words,
        alignment_summary.omitted_words,
        alignment_summary.inserted_words,
    ));

    let mismatches: Vec<String> = alignment_summary
        .word_diffs
        .iter()
        .filter(|d| d.status != "ok")
        .map(|d| match d.status.as_str() {
            "substituted" => format!(
                "{} -> {}",
                d.expected.as_deref().unwrap_or("?"),
                d.actual.as_deref().unwrap_or("?")
            ),
            "omitted" => format!("omitted '{}'", d.expected.as_deref().unwrap_or("?")),
            "inserted" => format!("inserted '{}'", d.actual.as_deref().unwrap_or("?")),
            other => other.to_string(),
        })
        .collect();

    if mismatches.is_empty() {
        lines.push("Word differences: none (exact normalized word match).".to_string());
    } else {
        lines.push(format!("Word differences: {}", mismatches.join("; ")));
    }

    if let Some(ac) = acoustic_summary {
        let mut parts = Vec::new();
        if let Some(d) = ac.duration_secs {
            parts.push(format!("duration={d:.1}s"));
        }
        if let Some(wpm) = ac.speaking_rate_wpm {
            parts.push(format!("pace={wpm:.0}wpm"));
        }
        if let Some(pauses) = ac.pause_count {
            parts.push(format!("pauses={pauses}"));
        }
        if let Some(vr) = ac.voice_ratio {
            parts.push(format!("voice_ratio={:.0}%", vr * 100.0));
        }
        if let Some(pv) = ac.pitch_variation_hz {
            parts.push(format!("pitch_var={pv:.1}Hz"));
        }
        if !parts.is_empty() {
            lines.push(format!("Client acoustic summary: {}", parts.join(", ")));
        }
    }

    lines.push(
        "Constraint: Give supportive, concrete articulation and pacing tips without claiming phoneme-level ground truth."
            .to_string(),
    );

    TextPaEvidence {
        pattern: "TextPA".to_string(),
        expected_text: expected_text.trim().to_string(),
        transcript: transcript.trim().to_string(),
        alignment_summary: alignment_summary.clone(),
        acoustic_summary: acoustic_summary.cloned(),
        stored_audio: false,
        phoneme_scoring: false,
        limitations,
        evidence_text: lines.join("\n"),
    }
}
