//! Offline native Speech (TTS / ASR) runtime for WordBridge Coach v2.
//!
//! Zero Docker, zero heavy C/C++ FFI linker requirements — compiles cleanly
//! on `x86_64-pc-windows-gnu` and integrates local Piper CLI, Windows SAPI,
//! and whisper.cpp CLI binaries with strict security and privacy boundaries.

pub mod asr;
pub mod cache;
pub mod error;
pub mod setup;
pub mod tts;

use serde::{Deserialize, Serialize};

pub use asr::{
    align_transcript, build_textpa_evidence, parse_allowed_mime, validate_audio_upload,
    verify_magic_bytes, AcousticSummary, AlignmentSummary, AllowedAudioMime, AsrCapabilities,
    AsrEngine, AsrTranscription, EphemeralAudioFile, TextPaEvidence, WordDiff, MAX_AUDIO_BYTES,
    MAX_AUDIO_DURATION_SECS,
};
pub use cache::{compute_cache_key, CacheOutcome, CacheStats, CacheStatus, WavDiskCache};
pub use error::{SpeechError, SpeechResult};
pub use setup::{AudioAssetSpec, AudioSetupPlan};
pub use tts::{
    normalize_rate, rate_to_piper_length_scale, rate_to_sapi_rate, TtsBackendKind,
    TtsCapabilities, TtsEngine, TtsSynthesisResult,
};

/// Speech crate version identifier.
pub const SPEECH_VERSION: &str = env!("CARGO_PKG_VERSION");

/// Combined TTS + ASR runtime capability report.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpeechCapabilities {
    pub tts: TtsCapabilities,
    pub asr: AsrCapabilities,
}

impl SpeechCapabilities {
    /// Collects honest capabilities from the given TTS and ASR engines.
    pub fn collect(tts: &TtsEngine, asr: &AsrEngine) -> Self {
        Self {
            tts: tts.capabilities(),
            asr: asr.capabilities(),
        }
    }
}
