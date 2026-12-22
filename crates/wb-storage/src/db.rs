//! Thread-safe SQLite connection handle with WAL enforcement and verified `VACUUM INTO` backups.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use rusqlite::{Connection, OpenFlags, Transaction};
use serde::{Deserialize, Serialize};

use crate::error::{Result, StorageError};
use crate::migrations;

/// Receipt returned after a verified SQLite backup.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupReceipt {
    pub backup_path: String,
    pub size_bytes: u64,
    pub integrity_ok: bool,
    pub created_at: String,
}

/// Thread-safe handle to an embedded SQLite database.
#[derive(Clone)]
pub struct Database {
    conn: Arc<Mutex<Connection>>,
    path: Option<PathBuf>,
}

impl std::fmt::Debug for Database {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Database")
            .field("path", &self.path)
            .finish()
    }
}

impl Database {
    /// Open (or create) a file-backed SQLite database, enforce WAL & PRAGMAs, and run migrations.
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        let path = path.as_ref().to_path_buf();
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)?;
            }
        }
        let mut conn = Connection::open(&path)?;
        configure_connection(&conn)?;
        migrations::apply_migrations(&mut conn)?;
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            path: Some(path),
        })
    }

    /// Open an isolated in-memory SQLite database, enforce PRAGMAs, and run migrations.
    pub fn open_in_memory() -> Result<Self> {
        let mut conn = Connection::open_in_memory()?;
        configure_connection(&conn)?;
        migrations::apply_migrations(&mut conn)?;
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            path: None,
        })
    }

    /// Return the database file path, if file-backed.
    pub fn db_path(&self) -> Option<&Path> {
        self.path.as_deref()
    }

    /// Return the current database file size in bytes (0 for in-memory databases).
    pub fn db_size_bytes(&self) -> u64 {
        self.path
            .as_deref()
            .and_then(|p| std::fs::metadata(p).ok())
            .map(|m| m.len())
            .unwrap_or(0)
    }

    /// Execute a closure with shared access to the underlying `rusqlite::Connection`.
    pub fn with_conn<T>(&self, f: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
        let guard = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        f(&guard)
    }

    /// Execute a closure inside an atomic SQLite transaction.
    pub fn with_tx<T>(&self, f: impl FnOnce(&Transaction<'_>) -> Result<T>) -> Result<T> {
        let mut guard = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let tx = guard.transaction()?;
        let res = f(&tx)?;
        tx.commit()?;
        Ok(res)
    }

    /// Re-run pending migrations (idempotent).
    pub fn run_migrations(&self) -> Result<usize> {
        let mut guard = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        migrations::apply_migrations(&mut guard)
    }

    /// Create a consistent online backup using `VACUUM INTO`, then verify it with
    /// `PRAGMA integrity_check` on a fresh connection to the backup file.
    pub fn backup_to(&self, dest_path: impl AsRef<Path>) -> Result<BackupReceipt> {
        let dest = dest_path.as_ref();
        if let Some(parent) = dest.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)?;
            }
        }
        // `VACUUM INTO` fails if the destination file already exists.
        if dest.exists() {
            std::fs::remove_file(dest)?;
        }

        let dest_str = dest.to_string_lossy().to_string();
        {
            let guard = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
            guard.execute("VACUUM INTO ?1", [&dest_str])?;
        }

        // Verify backup integrity on an independent read-only connection.
        let verify_conn = Connection::open_with_flags(dest, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        let integrity: String =
            verify_conn.query_row("PRAGMA integrity_check;", [], |row| row.get(0))?;
        drop(verify_conn);

        if !integrity.trim().eq_ignore_ascii_case("ok") {
            let _ = std::fs::remove_file(dest);
            return Err(StorageError::IntegrityCheckFailed(integrity));
        }

        let size_bytes = std::fs::metadata(dest)?.len();
        Ok(BackupReceipt {
            backup_path: dest_str,
            size_bytes,
            integrity_ok: true,
            created_at: now_iso(),
        })
    }
}

/// Enforce mandatory SQLite PRAGMAs on every connection (`docs/V2_CONTRACTS.md §1`).
pub fn configure_connection(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA foreign_keys = ON;
         PRAGMA busy_timeout = 5000;",
    )?;
    Ok(())
}

/// Current UTC timestamp formatted as ISO-8601 (`YYYY-MM-DDTHH:MM:SSZ`).
pub fn now_iso() -> String {
    chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

/// Generate a new opaque UUID v4 string with an optional prefix (e.g. `card-`, `rev-`).
pub fn new_id(prefix: &str) -> String {
    format!("{prefix}-{}", uuid::Uuid::new_v4())
}
