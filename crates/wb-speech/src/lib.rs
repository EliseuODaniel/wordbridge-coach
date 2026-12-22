//! Speech (TTS / ASR) adapter orchestration for WordBridge Coach v2.

/// Speech crate version identifier.
pub const SPEECH_VERSION: &str = env!("CARGO_PKG_VERSION");

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn speech_version_is_non_empty() {
        assert!(!SPEECH_VERSION.is_empty());
    }
}
