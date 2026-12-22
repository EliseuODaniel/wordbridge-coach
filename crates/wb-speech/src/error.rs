//! Error types for the `wb-speech` crate.

use thiserror::Error;

/// Unified error type for TTS, ASR, caching, and audio setup operations.
#[derive(Debug, Error)]
pub enum SpeechError {
    #[error("invalid input: {0}")]
    InvalidInput(String),

    #[error("unsupported media type: {0}")]
    UnsupportedMediaType(String),

    #[error("audio magic bytes do not match declared media type {declared}")]
    MagicBytesMismatch { declared: String },

    #[error("audio payload too large: {actual_bytes} bytes exceeds limit of {max_bytes} bytes")]
    PayloadTooLarge {
        actual_bytes: usize,
        max_bytes: usize,
    },

    #[error("audio duration {actual_secs:.2}s exceeds limit of {max_secs:.2}s")]
    DurationTooLong { actual_secs: f32, max_secs: f32 },

    #[error("TTS engine unavailable: {0}")]
    TtsUnavailable(String),

    #[error("ASR engine unavailable: {0}")]
    AsrUnavailable(String),

    #[error("speech synthesis failed: {0}")]
    SynthesisFailed(String),

    #[error("speech transcription failed: {0}")]
    TranscriptionFailed(String),

    #[error("speech subprocess timed out after {timeout_secs}s")]
    Timeout { timeout_secs: u64 },

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
}

pub type SpeechResult<T> = Result<T, SpeechError>;
