//! Embedded SQLite + FTS5 storage layer for WordBridge Coach v2.

/// Storage crate version identifier.
pub const STORAGE_VERSION: &str = env!("CARGO_PKG_VERSION");

/// Verify bundled SQLite version is accessible.
pub fn sqlite_version() -> &'static str {
    rusqlite::version()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_sqlite_is_available() {
        assert!(!sqlite_version().is_empty());
    }
}
