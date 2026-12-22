//! Versioned atomic WAV disk cache with single-flight request coalescing.

use std::collections::HashMap;
use std::future::Future;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::sync::{watch, Mutex};

use crate::error::{SpeechError, SpeechResult};

/// Cache lookup outcome for `X-Cache` response headers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum CacheStatus {
    Hit,
    Miss,
}

impl CacheStatus {
    /// Returns the canonical HTTP `X-Cache` header value (`"HIT"` or `"MISS"`).
    pub fn as_header_value(self) -> &'static str {
        match self {
            CacheStatus::Hit => "HIT",
            CacheStatus::Miss => "MISS",
        }
    }
}

/// Result returned by [`WavDiskCache::get_or_synthesize`].
#[derive(Debug, Clone)]
pub struct CacheOutcome {
    pub key: String,
    pub bytes: Vec<u8>,
    pub status: CacheStatus,
}

/// Summary statistics for the on-disk WAV cache.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct CacheStats {
    pub entries: usize,
    pub total_bytes: u64,
}

type InFlightPayload = Result<Vec<u8>, String>;
type InFlightReceiver = watch::Receiver<Option<InFlightPayload>>;

/// Computes the deterministic SHA-256 hex cache key for `(engine_version, lang, rate, text)`.
pub fn compute_cache_key(engine_version: &str, lang: &str, rate: f32, text: &str) -> String {
    let mut hasher = Sha256::new();
    let normalized_rate = format!("{rate:.3}");
    hasher.update(engine_version.as_bytes());
    hasher.update([0u8]);
    hasher.update(lang.trim().to_ascii_lowercase().as_bytes());
    hasher.update([0u8]);
    hasher.update(normalized_rate.as_bytes());
    hasher.update([0u8]);
    hasher.update(text.as_bytes());
    let digest = hasher.finalize();
    hex_encode(&digest)
}

fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

/// Guard that cleans up an in-flight entry if the leader future is cancelled or panics.
struct LeaderCleanupGuard {
    key: String,
    in_flight: Arc<Mutex<HashMap<String, InFlightReceiver>>>,
    tx: Option<watch::Sender<Option<InFlightPayload>>>,
    completed: bool,
}

impl LeaderCleanupGuard {
    fn finish(mut self, payload: InFlightPayload) {
        self.completed = true;
        if let Some(tx) = self.tx.take() {
            let _ = tx.send(Some(payload));
        }
        // Removal from `in_flight` is performed asynchronously by caller before finish,
        // or in Drop as a fallback.
    }
}

impl Drop for LeaderCleanupGuard {
    fn drop(&mut self) {
        if !self.completed {
            if let Some(tx) = self.tx.take() {
                let _ = tx.send(Some(Err(
                    "synthesis leader was cancelled before completion".to_string()
                )));
            }
            if let Ok(mut map) = self.in_flight.try_lock() {
                map.remove(&self.key);
            } else {
                let in_flight = Arc::clone(&self.in_flight);
                let key = self.key.clone();
                if let Ok(handle) = tokio::runtime::Handle::try_current() {
                    handle.spawn(async move {
                        in_flight.lock().await.remove(&key);
                    });
                }
            }
        }
    }
}

/// Atomic on-disk WAV cache with single-flight coalescing across concurrent requests.
#[derive(Debug, Clone)]
pub struct WavDiskCache {
    dir: PathBuf,
    in_flight: Arc<Mutex<HashMap<String, InFlightReceiver>>>,
}

impl WavDiskCache {
    /// Creates a new cache rooted at `dir`, creating the directory if needed.
    pub fn new(dir: impl Into<PathBuf>) -> SpeechResult<Self> {
        let dir = dir.into();
        std::fs::create_dir_all(&dir)?;
        Ok(Self {
            dir,
            in_flight: Arc::new(Mutex::new(HashMap::new())),
        })
    }

    /// Returns the cache directory path.
    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// Returns the canonical WAV path for a given cache key.
    pub fn entry_path(&self, key: &str) -> PathBuf {
        self.dir.join(format!("{key}.wav"))
    }

    /// Computes disk usage statistics for all `.wav` entries currently in the cache directory.
    pub fn stats(&self) -> SpeechResult<CacheStats> {
        let mut stats = CacheStats::default();
        if !self.dir.exists() {
            return Ok(stats);
        }
        for entry in std::fs::read_dir(&self.dir)? {
            let entry = entry?;
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) == Some("wav") {
                if let Ok(meta) = entry.metadata() {
                    if meta.is_file() {
                        stats.entries += 1;
                        stats.total_bytes += meta.len();
                    }
                }
            }
        }
        Ok(stats)
    }

    /// Atomically writes `bytes` to `<dir>/<key>.wav` by writing to a temporary file
    /// in the same directory and renaming it into place.
    pub async fn put_atomic(&self, key: &str, bytes: &[u8]) -> SpeechResult<PathBuf> {
        let dir = self.dir.clone();
        let target = self.entry_path(key);
        let data = bytes.to_vec();

        tokio::task::spawn_blocking(move || write_atomic_in_dir(&dir, &target, &data))
            .await
            .map_err(|err| SpeechError::SynthesisFailed(format!("cache write task failed: {err}")))?
    }

    /// Reads an existing cache entry from disk if present and non-empty.
    pub async fn get(&self, key: &str) -> SpeechResult<Option<Vec<u8>>> {
        let path = self.entry_path(key);
        match tokio::fs::read(&path).await {
            Ok(bytes) if !bytes.is_empty() => Ok(Some(bytes)),
            Ok(_) => Ok(None),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(err) => Err(SpeechError::Io(err)),
        }
    }

    /// Returns cached WAV bytes on hit, or coalesces concurrent misses so `synthesize`
    /// runs at most once per key.
    ///
    /// - Fast disk hit: returns `CacheStatus::Hit`.
    /// - Leader synthesis: runs `synthesize`, writes atomically to disk, returns `CacheStatus::Miss`.
    /// - Coalesced concurrent follower: waits for leader and returns `CacheStatus::Hit`.
    pub async fn get_or_synthesize<F, Fut>(
        &self,
        engine_version: &str,
        lang: &str,
        rate: f32,
        text: &str,
        synthesize: F,
    ) -> SpeechResult<CacheOutcome>
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = SpeechResult<Vec<u8>>>,
    {
        let key = compute_cache_key(engine_version, lang, rate, text);

        // Fast path: already on disk.
        if let Some(bytes) = self.get(&key).await? {
            return Ok(CacheOutcome {
                key,
                bytes,
                status: CacheStatus::Hit,
            });
        }

        // Coordinate single-flight synthesis.
        enum Role {
            Leader(LeaderCleanupGuard),
            Follower(InFlightReceiver),
            DiskHit(Vec<u8>),
        }

        let role = {
            let mut guard = self.in_flight.lock().await;
            if let Some(rx) = guard.get(&key) {
                Role::Follower(rx.clone())
            } else if let Some(bytes) = self.get(&key).await? {
                Role::DiskHit(bytes)
            } else {
                let (tx, rx) = watch::channel(None);
                guard.insert(key.clone(), rx);
                Role::Leader(LeaderCleanupGuard {
                    key: key.clone(),
                    in_flight: Arc::clone(&self.in_flight),
                    tx: Some(tx),
                    completed: false,
                })
            }
        };

        match role {
            Role::DiskHit(bytes) => Ok(CacheOutcome {
                key,
                bytes,
                status: CacheStatus::Hit,
            }),
            Role::Follower(mut rx) => {
                let payload = rx
                    .wait_for(|v| v.is_some())
                    .await
                    .map_err(|_| {
                        SpeechError::SynthesisFailed(
                            "in-flight synthesis channel closed unexpectedly".to_string(),
                        )
                    })?
                    .clone()
                    .ok_or_else(|| {
                        SpeechError::SynthesisFailed(
                            "in-flight synthesis produced empty state".to_string(),
                        )
                    })?;

                match payload {
                    Ok(bytes) => Ok(CacheOutcome {
                        key,
                        bytes,
                        status: CacheStatus::Hit,
                    }),
                    Err(msg) => Err(SpeechError::SynthesisFailed(msg)),
                }
            }
            Role::Leader(cleanup_guard) => {
                let result = synthesize().await;
                match result {
                    Ok(bytes) => {
                        if let Err(err) = self.put_atomic(&key, &bytes).await {
                            self.in_flight.lock().await.remove(&key);
                            cleanup_guard.finish(Err(err.to_string()));
                            return Err(err);
                        }
                        self.in_flight.lock().await.remove(&key);
                        cleanup_guard.finish(Ok(bytes.clone()));
                        Ok(CacheOutcome {
                            key,
                            bytes,
                            status: CacheStatus::Miss,
                        })
                    }
                    Err(err) => {
                        let msg = err.to_string();
                        self.in_flight.lock().await.remove(&key);
                        cleanup_guard.finish(Err(msg));
                        Err(err)
                    }
                }
            }
        }
    }
}

fn write_atomic_in_dir(dir: &Path, target: &Path, data: &[u8]) -> SpeechResult<PathBuf> {
    std::fs::create_dir_all(dir)?;
    let mut tmp = tempfile::Builder::new()
        .prefix(".wb-tts-tmp-")
        .suffix(".wav")
        .tempfile_in(dir)?;
    tmp.write_all(data)?;
    tmp.flush()?;
    let _ = tmp.as_file().sync_all();

    tmp.persist(target).map_err(|err| SpeechError::Io(err.error))?;
    Ok(target.to_path_buf())
}
