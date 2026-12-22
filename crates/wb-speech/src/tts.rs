//! Offline native Text-to-Speech (TTS) engine with automatic backend detection:
//! 1. Piper neural CLI (`piper.exe` + `.onnx` voice model)
//! 2. Windows native offline SAPI (`System.Speech.Synthesis.SpeechSynthesizer`)
//! 3. Honest `browser_only` fallback when no local backend is available.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

use crate::cache::{CacheStatus, WavDiskCache};
use crate::error::{SpeechError, SpeechResult};
use crate::setup::{
    default_bin_dir, default_models_dir, default_tts_cache_dir, find_binary, find_piper_models,
    is_windows_sapi_available,
};

/// Maximum allowed input text length for offline TTS synthesis.
pub const MAX_TTS_TEXT_CHARS: usize = 2_000;

/// Minimum and maximum supported playback speech rates.
pub const MIN_TTS_RATE: f32 = 0.5;
pub const MAX_TTS_RATE: f32 = 2.0;

/// Subprocess timeout for a single TTS synthesis call.
const TTS_TIMEOUT_SECS: u64 = 30;

/// Supported local TTS backend kinds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TtsBackendKind {
    Piper,
    WindowsSapi,
    BrowserOnly,
}

impl TtsBackendKind {
    pub fn as_str(self) -> &'static str {
        match self {
            TtsBackendKind::Piper => "piper",
            TtsBackendKind::WindowsSapi => "windows_sapi",
            TtsBackendKind::BrowserOnly => "browser_only",
        }
    }
}

/// Honest runtime TTS capabilities payload.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TtsCapabilities {
    pub tts_available: bool,
    pub engine: String,
    pub available_languages: Vec<String>,
    pub voices: Vec<String>,
    pub browser_fallback: bool,
    pub models_dir: String,
}

/// Synthesized WAV payload with cache metadata for HTTP headers.
#[derive(Debug, Clone)]
pub struct TtsSynthesisResult {
    pub audio_wav: Vec<u8>,
    pub engine: String,
    pub cache_status: CacheStatus,
    pub cache_key: String,
    pub content_type: &'static str,
}

#[derive(Debug, Clone)]
enum ResolvedTtsBackend {
    Piper {
        binary: PathBuf,
        models: Vec<PathBuf>,
    },
    WindowsSapi {
        powershell: PathBuf,
    },
    BrowserOnly,
}

/// Ephemeral temp file guard that always removes the file on drop.
struct TempWavGuard {
    path: PathBuf,
}

impl TempWavGuard {
    fn new_unique(prefix: &str) -> SpeechResult<Self> {
        let tmp = tempfile::Builder::new()
            .prefix(prefix)
            .suffix(".wav")
            .tempfile()?;
        let path = tmp.into_temp_path().keep().map_err(|e| SpeechError::Io(e.error))?;
        Ok(Self { path })
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempWavGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

/// Offline TTS engine backed by Piper, Windows SAPI, or browser fallback,
/// fronted by an atomic single-flight WAV disk cache.
#[derive(Debug, Clone)]
pub struct TtsEngine {
    backend: ResolvedTtsBackend,
    models_dir: PathBuf,
    cache: WavDiskCache,
}

impl TtsEngine {
    /// Auto-detects local TTS backends using default `%LOCALAPPDATA%\WordBridgeCoach` paths.
    pub fn auto_detect() -> SpeechResult<Self> {
        Self::with_paths(
            default_tts_cache_dir(),
            default_bin_dir(),
            default_models_dir(),
        )
    }

    /// Auto-detects local TTS backends using explicit cache, bin, and models directories.
    pub fn with_paths(
        cache_dir: impl Into<PathBuf>,
        bin_dir: impl Into<PathBuf>,
        models_dir: impl Into<PathBuf>,
    ) -> SpeechResult<Self> {
        let cache = WavDiskCache::new(cache_dir)?;
        let bin_dir = bin_dir.into();
        let models_dir = models_dir.into();

        let piper_bin = find_binary(std::slice::from_ref(&bin_dir), &["piper.exe", "piper"]);
        let piper_models = find_piper_models(std::slice::from_ref(&models_dir));

        let backend = if let (Some(binary), false) = (piper_bin, piper_models.is_empty()) {
            ResolvedTtsBackend::Piper {
                binary,
                models: piper_models,
            }
        } else if is_windows_sapi_available() {
            if let Some(powershell) = find_binary(&[], &["powershell.exe", "powershell"]) {
                ResolvedTtsBackend::WindowsSapi { powershell }
            } else {
                ResolvedTtsBackend::BrowserOnly
            }
        } else {
            ResolvedTtsBackend::BrowserOnly
        };

        Ok(Self {
            backend,
            models_dir,
            cache,
        })
    }

    /// Creates a `TtsEngine` forced to Windows SAPI (if `powershell.exe` is present)
    /// for targeted testing or explicit configuration.
    pub fn with_windows_sapi(
        cache_dir: impl Into<PathBuf>,
        models_dir: impl Into<PathBuf>,
    ) -> SpeechResult<Self> {
        let cache = WavDiskCache::new(cache_dir)?;
        let models_dir = models_dir.into();
        let backend = if let Some(powershell) = find_binary(&[], &["powershell.exe", "powershell"]) {
            ResolvedTtsBackend::WindowsSapi { powershell }
        } else {
            ResolvedTtsBackend::BrowserOnly
        };
        Ok(Self {
            backend,
            models_dir,
            cache,
        })
    }

    /// Returns the detected backend kind.
    pub fn backend_kind(&self) -> TtsBackendKind {
        match self.backend {
            ResolvedTtsBackend::Piper { .. } => TtsBackendKind::Piper,
            ResolvedTtsBackend::WindowsSapi { .. } => TtsBackendKind::WindowsSapi,
            ResolvedTtsBackend::BrowserOnly => TtsBackendKind::BrowserOnly,
        }
    }

    /// Returns a reference to the underlying atomic WAV disk cache.
    pub fn cache(&self) -> &WavDiskCache {
        &self.cache
    }

    /// Returns honest local TTS capabilities.
    pub fn capabilities(&self) -> TtsCapabilities {
        match &self.backend {
            ResolvedTtsBackend::Piper { models, .. } => {
                let voices: Vec<String> = models
                    .iter()
                    .filter_map(|p| p.file_stem().and_then(|s| s.to_str()).map(String::from))
                    .collect();
                let mut langs: Vec<String> = voices
                    .iter()
                    .filter_map(|v| v.split('-').next().map(|s| s.replace('_', "-")))
                    .collect();
                if langs.is_empty() {
                    langs.push("en-US".to_string());
                }
                langs.sort();
                langs.dedup();
                TtsCapabilities {
                    tts_available: true,
                    engine: TtsBackendKind::Piper.as_str().to_string(),
                    available_languages: langs,
                    voices,
                    browser_fallback: true,
                    models_dir: self.models_dir.to_string_lossy().into_owned(),
                }
            }
            ResolvedTtsBackend::WindowsSapi { .. } => TtsCapabilities {
                tts_available: true,
                engine: TtsBackendKind::WindowsSapi.as_str().to_string(),
                available_languages: vec!["en-US".to_string()],
                voices: vec!["windows-sapi-en".to_string()],
                browser_fallback: true,
                models_dir: self.models_dir.to_string_lossy().into_owned(),
            },
            ResolvedTtsBackend::BrowserOnly => TtsCapabilities {
                tts_available: false,
                engine: TtsBackendKind::BrowserOnly.as_str().to_string(),
                available_languages: Vec::new(),
                voices: Vec::new(),
                browser_fallback: true,
                models_dir: self.models_dir.to_string_lossy().into_owned(),
            },
        }
    }

    /// Synthesizes `text` into PCM WAV bytes using the active offline backend and disk cache.
    pub async fn synthesize(
        &self,
        text: &str,
        lang: &str,
        rate: f32,
    ) -> SpeechResult<TtsSynthesisResult> {
        self.synthesize_with_voice(text, lang, rate, None).await
    }

    /// Synthesizes `text` with an optional voice selector (matched against Piper `.onnx` stems).
    pub async fn synthesize_with_voice(
        &self,
        text: &str,
        lang: &str,
        rate: f32,
        voice: Option<&str>,
    ) -> SpeechResult<TtsSynthesisResult> {
        let trimmed = text.trim();
        if trimmed.is_empty() {
            return Err(SpeechError::InvalidInput(
                "TTS text must not be empty".to_string(),
            ));
        }
        if trimmed.chars().count() > MAX_TTS_TEXT_CHARS {
            return Err(SpeechError::InvalidInput(format!(
                "TTS text exceeds maximum length of {MAX_TTS_TEXT_CHARS} characters"
            )));
        }

        let normalized_rate = normalize_rate(rate);
        let normalized_lang = if lang.trim().is_empty() {
            "en-US"
        } else {
            lang.trim()
        };

        let engine_tag = match &self.backend {
            ResolvedTtsBackend::Piper { models, .. } => {
                let model = select_piper_model(models, voice);
                let stem = model
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("default");
                format!("piper:{}:{}", crate::SPEECH_VERSION, stem)
            }
            ResolvedTtsBackend::WindowsSapi { .. } => {
                format!("windows_sapi:{}", crate::SPEECH_VERSION)
            }
            ResolvedTtsBackend::BrowserOnly => {
                return Err(SpeechError::TtsUnavailable(
                    "neither Piper nor Windows SAPI is available; use browser Web Speech API"
                        .to_string(),
                ));
            }
        };

        let backend = self.backend.clone();
        let text_owned = trimmed.to_string();
        let lang_owned = normalized_lang.to_string();
        let voice_owned = voice.map(str::to_string);

        let outcome = self
            .cache
            .get_or_synthesize(
                &engine_tag,
                normalized_lang,
                normalized_rate,
                trimmed,
                move || async move {
                    match backend {
                        ResolvedTtsBackend::Piper { binary, models } => {
                            let model = select_piper_model(&models, voice_owned.as_deref());
                            synthesize_piper(&binary, model, &text_owned, normalized_rate).await
                        }
                        ResolvedTtsBackend::WindowsSapi { powershell } => {
                            synthesize_windows_sapi(
                                &powershell,
                                &text_owned,
                                &lang_owned,
                                normalized_rate,
                            )
                            .await
                        }
                        ResolvedTtsBackend::BrowserOnly => Err(SpeechError::TtsUnavailable(
                            "no local TTS backend available".to_string(),
                        )),
                    }
                },
            )
            .await?;

        Ok(TtsSynthesisResult {
            audio_wav: outcome.bytes,
            engine: self.backend_kind().as_str().to_string(),
            cache_status: outcome.status,
            cache_key: outcome.key,
            content_type: "audio/wav",
        })
    }
}

/// Clamps speech rate into `[0.5, 2.0]`, defaulting non-finite values to `1.0`.
pub fn normalize_rate(rate: f32) -> f32 {
    if !rate.is_finite() || rate <= 0.0 {
        return 1.0;
    }
    rate.clamp(MIN_TTS_RATE, MAX_TTS_RATE)
}

/// Converts playback rate (`0.75x`, `0.9x`, `1.0x`, `1.15x`) to Piper `--length_scale` (`1.0 / rate`).
pub fn rate_to_piper_length_scale(rate: f32) -> f32 {
    let clamped = normalize_rate(rate);
    1.0 / clamped
}

/// Converts playback rate (`0.75x`, `0.9x`, `1.0x`, `1.15x`) to Windows SAPI `Rate` (`-10..=10`).
pub fn rate_to_sapi_rate(rate: f32) -> i32 {
    let clamped = normalize_rate(rate);
    let delta_pct = (clamped * 100.0).round() - 100.0;
    (delta_pct / 10.0).round().clamp(-10.0, 10.0) as i32
}

fn select_piper_model<'a>(models: &'a [PathBuf], voice: Option<&str>) -> &'a PathBuf {
    if let Some(requested) = voice.map(str::trim).filter(|v| !v.is_empty()) {
        if let Some(found) = models.iter().find(|p| {
            p.file_stem()
                .and_then(|s| s.to_str())
                .is_some_and(|stem| stem.eq_ignore_ascii_case(requested))
        }) {
            return found;
        }
    }
    &models[0]
}

fn verify_wav_output(bytes: &[u8], engine: &str) -> SpeechResult<()> {
    if bytes.len() < 44 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return Err(SpeechError::SynthesisFailed(format!(
            "{engine} produced invalid WAV output ({} bytes)",
            bytes.len()
        )));
    }
    Ok(())
}

async fn synthesize_piper(
    piper_bin: &Path,
    model_path: &Path,
    text: &str,
    rate: f32,
) -> SpeechResult<Vec<u8>> {
    let temp_wav = TempWavGuard::new_unique("wb-piper-")?;
    let length_scale = format!("{:.3}", rate_to_piper_length_scale(rate));

    let mut child = Command::new(piper_bin)
        .arg("--model")
        .arg(model_path)
        .arg("--length_scale")
        .arg(&length_scale)
        .arg("--output_file")
        .arg(temp_wav.path())
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|err| SpeechError::SynthesisFailed(format!("failed to spawn piper: {err}")))?;

    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(text.as_bytes()).await.map_err(|err| {
            SpeechError::SynthesisFailed(format!("failed writing text to piper stdin: {err}"))
        })?;
        stdin.write_all(b"\n").await.map_err(|err| {
            SpeechError::SynthesisFailed(format!("failed terminating piper stdin: {err}"))
        })?;
        drop(stdin);
    }

    let output = tokio::time::timeout(
        Duration::from_secs(TTS_TIMEOUT_SECS),
        child.wait_with_output(),
    )
    .await
    .map_err(|_| SpeechError::Timeout {
        timeout_secs: TTS_TIMEOUT_SECS,
    })?
    .map_err(|err| SpeechError::SynthesisFailed(format!("piper wait failed: {err}")))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(SpeechError::SynthesisFailed(format!(
            "piper exited with {}: {}",
            output.status,
            stderr.trim()
        )));
    }

    let bytes = tokio::fs::read(temp_wav.path()).await?;
    verify_wav_output(&bytes, "piper")?;
    Ok(bytes)
}

async fn synthesize_windows_sapi(
    powershell_bin: &Path,
    text: &str,
    lang: &str,
    rate: f32,
) -> SpeechResult<Vec<u8>> {
    let temp_wav = TempWavGuard::new_unique("wb-sapi-")?;
    let text_b64 = base64::engine::general_purpose::STANDARD.encode(text.as_bytes());
    let sapi_rate = rate_to_sapi_rate(rate).to_string();
    let lang_prefix = lang
        .split(['-', '_'])
        .next()
        .unwrap_or("en")
        .to_ascii_lowercase();

    // All user-controlled data is passed via environment variables (base64 UTF-8 for text),
    // avoiding any shell interpolation or codepage corruption.
    const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
    $targetLang = $env:WB_TTS_LANG
    $voices = $synth.GetInstalledVoices() | Where-Object { $_.Enabled }
    $chosen = $voices | Where-Object { $_.VoiceInfo.Culture.Name -ieq $targetLang } | Select-Object -First 1
    if (-not $chosen) {
        $prefix = ($targetLang -split '[-_]')[0]
        $chosen = $voices | Where-Object { $_.VoiceInfo.Culture.TwoLetterISOLanguageName -ieq $prefix } | Select-Object -First 1
    }
    if (-not $chosen) {
        $chosen = $voices | Where-Object { $_.VoiceInfo.Culture.TwoLetterISOLanguageName -ieq 'en' } | Select-Object -First 1
    }
    if ($chosen) {
        $synth.SelectVoice($chosen.VoiceInfo.Name)
    }
    $synth.Rate = [int]$env:WB_TTS_RATE
    $text = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($env:WB_TTS_TEXT_B64))
    $synth.SetOutputToWaveFile($env:WB_TTS_OUT_PATH)
    $synth.Speak($text)
} finally {
    $synth.SetOutputToNull()
    $synth.Dispose()
}
"#;

    let mut cmd = Command::new(powershell_bin);
    cmd.arg("-NoProfile")
        .arg("-NonInteractive")
        .arg("-Command")
        .arg(SCRIPT)
        .env("WB_TTS_TEXT_B64", text_b64)
        .env("WB_TTS_OUT_PATH", temp_wav.path())
        .env("WB_TTS_RATE", sapi_rate)
        .env("WB_TTS_LANG", if lang.trim().is_empty() { &lang_prefix } else { lang })
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = tokio::time::timeout(Duration::from_secs(TTS_TIMEOUT_SECS), cmd.output())
        .await
        .map_err(|_| SpeechError::Timeout {
            timeout_secs: TTS_TIMEOUT_SECS,
        })?
        .map_err(|err| {
            SpeechError::SynthesisFailed(format!("failed to invoke Windows SAPI: {err}"))
        })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(SpeechError::SynthesisFailed(format!(
            "Windows SAPI exited with {}: {}",
            output.status,
            stderr.trim()
        )));
    }

    let bytes = tokio::fs::read(temp_wav.path()).await?;
    verify_wav_output(&bytes, "windows_sapi")?;
    Ok(bytes)
}
