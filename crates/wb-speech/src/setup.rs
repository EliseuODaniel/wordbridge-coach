//! Offline audio runtime setup plan and local installation checks
//! (used by `wordbridge setup-audio --check`).

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// Official Piper Windows x64 release archive URL.
pub const PIPER_RELEASE_URL: &str =
    "https://github.com/rhasspy/piper/releases/latest/download/piper_windows_amd64.zip";

/// Official default Piper English voice model (`en_US-lessac-medium`) URL.
pub const PIPER_VOICE_MODEL_URL: &str =
    "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx";

/// Official default Piper English voice model config JSON URL.
pub const PIPER_VOICE_CONFIG_URL: &str =
    "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx.json";

/// Official whisper.cpp Windows x64 release archive URL.
pub const WHISPER_CPP_RELEASE_URL: &str =
    "https://github.com/ggml-org/whisper.cpp/releases/latest";

/// Official whisper.cpp `ggml-base.bin` model URL.
pub const WHISPER_MODEL_URL: &str =
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin";

/// Expected default Piper voice filename.
pub const DEFAULT_PIPER_MODEL_FILENAME: &str = "en_US-lessac-medium.onnx";

/// Expected default Whisper GGML model filename.
pub const DEFAULT_WHISPER_MODEL_FILENAME: &str = "ggml-base.bin";

/// Description of one downloadable binary or model artifact.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioAssetSpec {
    pub name: String,
    pub kind: String,
    pub filename: String,
    pub target_dir: String,
    pub download_url: String,
    pub installed: bool,
    pub detected_path: Option<String>,
}

/// Complete offline audio setup plan and current installation status.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioSetupPlan {
    pub base_dir: String,
    pub bin_dir: String,
    pub models_dir: String,
    pub tts_cache_dir: String,
    pub piper_binary_installed: bool,
    pub piper_model_installed: bool,
    pub windows_sapi_fallback_available: bool,
    pub whisper_binary_installed: bool,
    pub whisper_model_installed: bool,
    pub assets: Vec<AudioAssetSpec>,
}

/// Returns the default WordBridge Coach local data root (`%LOCALAPPDATA%\WordBridgeCoach` on Windows).
pub fn default_app_data_root() -> PathBuf {
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        if !local_app_data.trim().is_empty() {
            return PathBuf::from(local_app_data).join("WordBridgeCoach");
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        if !home.trim().is_empty() {
            return PathBuf::from(home).join(".local").join("share").join("WordBridgeCoach");
        }
    }
    PathBuf::from("WordBridgeCoach")
}

/// Default `bin` directory (`%LOCALAPPDATA%\WordBridgeCoach\bin`).
pub fn default_bin_dir() -> PathBuf {
    default_app_data_root().join("bin")
}

/// Default `models` directory (`%LOCALAPPDATA%\WordBridgeCoach\models`).
pub fn default_models_dir() -> PathBuf {
    default_app_data_root().join("models")
}

/// Default TTS cache directory (`%LOCALAPPDATA%\WordBridgeCoach\cache\tts`).
pub fn default_tts_cache_dir() -> PathBuf {
    default_app_data_root().join("cache").join("tts")
}

/// Searches `preferred_dirs` first, then `PATH`, for any of `candidate_names`.
pub fn find_binary(preferred_dirs: &[PathBuf], candidate_names: &[&str]) -> Option<PathBuf> {
    for dir in preferred_dirs {
        for name in candidate_names {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            for name in candidate_names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }

    None
}

/// Finds all `.onnx` Piper voice models inside `search_dirs`.
pub fn find_piper_models(search_dirs: &[PathBuf]) -> Vec<PathBuf> {
    let mut found = Vec::new();
    for dir in search_dirs {
        if let Ok(entries) = std::fs::read_dir(dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file()
                    && path
                        .extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|ext| ext.eq_ignore_ascii_case("onnx"))
                {
                    found.push(path);
                }
            }
        }
    }
    found.sort();
    found.dedup();
    found
}

/// Finds `ggml-base.bin` (or any `.bin` whisper model matching `DEFAULT_WHISPER_MODEL_FILENAME`)
/// across repo-relative `asr_models/` and `%LOCALAPPDATA%\WordBridgeCoach\models\`.
pub fn find_whisper_model(extra_dirs: &[PathBuf]) -> Option<PathBuf> {
    let mut candidates = Vec::new();
    for dir in extra_dirs {
        candidates.push(dir.join(DEFAULT_WHISPER_MODEL_FILENAME));
    }
    candidates.push(PathBuf::from("asr_models").join(DEFAULT_WHISPER_MODEL_FILENAME));
    candidates.push(default_models_dir().join(DEFAULT_WHISPER_MODEL_FILENAME));

    // Also check parent directories when invoked from a nested crate/workspace dir.
    if let Ok(cwd) = std::env::current_dir() {
        for ancestor in cwd.ancestors().take(4) {
            candidates.push(
                ancestor
                    .join("asr_models")
                    .join(DEFAULT_WHISPER_MODEL_FILENAME),
            );
        }
    }

    candidates.into_iter().find(|p| p.is_file())
}

/// Checks if Windows PowerShell is available for offline SAPI fallback.
pub fn is_windows_sapi_available() -> bool {
    #[cfg(windows)]
    {
        find_binary(&[], &["powershell.exe", "powershell"]).is_some()
    }
    #[cfg(not(windows))]
    {
        false
    }
}

impl AudioSetupPlan {
    /// Inspects the local machine and builds an accurate [`AudioSetupPlan`].
    pub fn detect() -> Self {
        Self::detect_with_dirs(
            &default_app_data_root(),
            &default_bin_dir(),
            &default_models_dir(),
            &default_tts_cache_dir(),
            None,
        )
    }

    /// Inspects custom directories (useful for deterministic unit tests and custom installs).
    pub fn detect_with_dirs(
        base_dir: &Path,
        bin_dir: &Path,
        models_dir: &Path,
        tts_cache_dir: &Path,
        repo_asr_models_dir: Option<&Path>,
    ) -> Self {
        let preferred_bins = vec![bin_dir.to_path_buf()];
        let piper_bin = find_binary(&preferred_bins, &["piper.exe", "piper"]);
        let whisper_bin = find_binary(
            &preferred_bins,
            &["whisper-cli.exe", "main.exe", "whisper-cli"],
        );

        let piper_model_dirs = vec![models_dir.to_path_buf()];
        let piper_models = find_piper_models(&piper_model_dirs);
        let first_piper_model = piper_models.first().cloned();

        let mut whisper_model_dirs = vec![models_dir.to_path_buf()];
        if let Some(repo_dir) = repo_asr_models_dir {
            whisper_model_dirs.insert(0, repo_dir.to_path_buf());
        }
        let whisper_model = find_whisper_model(&whisper_model_dirs);

        let windows_sapi_fallback_available = is_windows_sapi_available();

        let bin_dir_str = bin_dir.to_string_lossy().into_owned();
        let models_dir_str = models_dir.to_string_lossy().into_owned();

        let assets = vec![
            AudioAssetSpec {
                name: "Piper TTS CLI".to_string(),
                kind: "binary".to_string(),
                filename: "piper.exe".to_string(),
                target_dir: bin_dir_str.clone(),
                download_url: PIPER_RELEASE_URL.to_string(),
                installed: piper_bin.is_some(),
                detected_path: piper_bin.as_ref().map(|p| p.to_string_lossy().into_owned()),
            },
            AudioAssetSpec {
                name: "Piper English Voice Model (en_US-lessac-medium)".to_string(),
                kind: "model".to_string(),
                filename: DEFAULT_PIPER_MODEL_FILENAME.to_string(),
                target_dir: models_dir_str.clone(),
                download_url: PIPER_VOICE_MODEL_URL.to_string(),
                installed: first_piper_model.is_some(),
                detected_path: first_piper_model
                    .as_ref()
                    .map(|p| p.to_string_lossy().into_owned()),
            },
            AudioAssetSpec {
                name: "Piper English Voice Config".to_string(),
                kind: "config".to_string(),
                filename: format!("{DEFAULT_PIPER_MODEL_FILENAME}.json"),
                target_dir: models_dir_str.clone(),
                download_url: PIPER_VOICE_CONFIG_URL.to_string(),
                installed: first_piper_model
                    .as_ref()
                    .map(|p| PathBuf::from(format!("{}.json", p.display())).is_file())
                    .unwrap_or(false),
                detected_path: first_piper_model
                    .as_ref()
                    .map(|p| PathBuf::from(format!("{}.json", p.display())))
                    .filter(|p| p.is_file())
                    .map(|p| p.to_string_lossy().into_owned()),
            },
            AudioAssetSpec {
                name: "whisper.cpp CLI".to_string(),
                kind: "binary".to_string(),
                filename: "whisper-cli.exe".to_string(),
                target_dir: bin_dir_str,
                download_url: WHISPER_CPP_RELEASE_URL.to_string(),
                installed: whisper_bin.is_some(),
                detected_path: whisper_bin
                    .as_ref()
                    .map(|p| p.to_string_lossy().into_owned()),
            },
            AudioAssetSpec {
                name: "Whisper Base GGML Model".to_string(),
                kind: "model".to_string(),
                filename: DEFAULT_WHISPER_MODEL_FILENAME.to_string(),
                target_dir: models_dir_str,
                download_url: WHISPER_MODEL_URL.to_string(),
                installed: whisper_model.is_some(),
                detected_path: whisper_model
                    .as_ref()
                    .map(|p| p.to_string_lossy().into_owned()),
            },
        ];

        Self {
            base_dir: base_dir.to_string_lossy().into_owned(),
            bin_dir: bin_dir.to_string_lossy().into_owned(),
            models_dir: models_dir.to_string_lossy().into_owned(),
            tts_cache_dir: tts_cache_dir.to_string_lossy().into_owned(),
            piper_binary_installed: piper_bin.is_some(),
            piper_model_installed: first_piper_model.is_some(),
            windows_sapi_fallback_available,
            whisper_binary_installed: whisper_bin.is_some(),
            whisper_model_installed: whisper_model.is_some(),
            assets,
        }
    }

    /// Formats a concise CLI report for `wordbridge setup-audio --check`.
    pub fn format_check_report(&self) -> String {
        let mut out = String::new();
        out.push_str("WordBridge Coach Offline Audio Setup Check\n");
        out.push_str(&format!("  Base dir   : {}\n", self.base_dir));
        out.push_str(&format!("  Bin dir    : {}\n", self.bin_dir));
        out.push_str(&format!("  Models dir : {}\n", self.models_dir));
        out.push_str(&format!("  TTS cache  : {}\n", self.tts_cache_dir));
        out.push_str(&format!(
            "  Windows SAPI fallback: {}\n",
            if self.windows_sapi_fallback_available {
                "AVAILABLE"
            } else {
                "unavailable"
            }
        ));
        out.push_str("\nAssets:\n");
        for asset in &self.assets {
            let status = if asset.installed { "OK" } else { "MISSING" };
            let location = asset
                .detected_path
                .as_deref()
                .unwrap_or(&asset.target_dir);
            out.push_str(&format!(
                "  [{status}] {} ({}) -> {}\n      URL: {}\n",
                asset.name, asset.filename, location, asset.download_url
            ));
        }
        out
    }

    /// Serializes the setup plan to pretty JSON for `--json` CLI output or diagnostics.
    pub fn to_json_pretty(&self) -> Result<String, serde_json::Error> {
        serde_json::to_string_pretty(self)
    }
}
