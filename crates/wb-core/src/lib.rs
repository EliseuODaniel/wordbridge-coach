//! Core pure-Rust domain engine for WordBridge Coach v2.
//!
//! Zero database, HTTP, or ML runtime dependencies.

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
