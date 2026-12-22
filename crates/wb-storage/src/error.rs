//! Storage error types for `wb-storage`.

use thiserror::Error;

/// Unified error type returned by all `wb-storage` operations.
#[derive(Debug, Error)]
pub enum StorageError {
    #[error("SQLite error: {0}")]
    Sqlite(#[from] rusqlite::Error),

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("JSON serialization error: {0}")]
    Json(#[from] serde_json::Error),

    #[error("Not found: {0}")]
    NotFound(String),

    #[error("Conflict: {0}")]
    Conflict(String),

    #[error("Validation error: {0}")]
    Validation(String),

    #[error("SQLite integrity check failed: {0}")]
    IntegrityCheckFailed(String),

    #[error("Content pack SHA-256 mismatch for {artifact}: expected {expected}, got {actual}")]
    ChecksumMismatch {
        artifact: String,
        expected: String,
        actual: String,
    },

    #[error("Database connection lock poisoned")]
    LockPoisoned,
}

/// Convenience result alias for `wb-storage`.
pub type Result<T> = std::result::Result<T, StorageError>;
