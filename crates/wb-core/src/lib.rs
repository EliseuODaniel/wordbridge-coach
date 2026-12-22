//! Core pure-Rust domain engine for WordBridge Coach v2.
//!
//! Zero database, HTTP, or ML runtime dependencies.

pub mod connected_speech;
pub mod content;
pub mod contrastive;
pub mod evaluator;
pub mod fsrs;
pub mod pedagogy;
pub mod placement;
pub mod policy;
pub mod reader;

/// Crate version identifier.
pub const CORE_VERSION: &str = env!("CARGO_PKG_VERSION");

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn core_version_is_non_empty() {
        assert!(!CORE_VERSION.is_empty());
    }
}
