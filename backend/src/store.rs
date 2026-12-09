//! Two-tier profile cache, optionally saved to disk.
//!
//! - `fresh`: profiles younger than CACHE_TTL (24h). Served without asking LeetCode.
//! - `stale`: every profile fetched in the last STALE_TTL (7 days). Used only when
//!   LeetCode is failing or pausing us, so visitors see last-known data instead of an error.
//!
//! Expiry is computed from each profile's own `generated_at`, so entries loaded from
//! disk after a restart keep their real age instead of getting a fresh 24h.

use std::{path::PathBuf, sync::Arc, time::Duration};

use chrono::Utc;
use moka::{future::Cache, Expiry};

use crate::compute::Wrapped;

pub type Key = (String, i32);

pub fn key(username: &str, year: i32) -> Key {
    (username.to_lowercase(), year)
}

struct AgeExpiry(Duration);

impl AgeExpiry {
    fn remaining(&self, w: &Wrapped) -> Duration {
        let age = (Utc::now().timestamp() - w.generated_at).max(0) as u64;
        self.0.saturating_sub(Duration::from_secs(age))
    }
}

impl Expiry<Key, Arc<Wrapped>> for AgeExpiry {
    fn expire_after_create(&self, _: &Key, v: &Arc<Wrapped>, _: std::time::Instant) -> Option<Duration> {
        Some(self.remaining(v))
    }
    fn expire_after_update(
        &self,
        _: &Key,
        v: &Arc<Wrapped>,
        _: std::time::Instant,
        _: Option<Duration>,
    ) -> Option<Duration> {
        Some(self.remaining(v))
    }
}

pub struct Store {
    pub fresh: Cache<Key, Arc<Wrapped>>,
    pub stale: Cache<Key, Arc<Wrapped>>,
    file: Option<PathBuf>,
}

impl Store {
    pub fn new(fresh_ttl: Duration, stale_ttl: Duration, capacity: u64, file: Option<PathBuf>) -> Self {
        Self {
            fresh: Cache::builder().max_capacity(capacity).expire_after(AgeExpiry(fresh_ttl)).build(),
            stale: Cache::builder().max_capacity(capacity).expire_after(AgeExpiry(stale_ttl)).build(),
            file,
        }
    }

    pub async fn remember(&self, w: Arc<Wrapped>) {
        self.stale.insert(key(&w.username, w.year), w).await;
    }

    pub async fn insert_many(&self, list: Vec<Wrapped>) -> usize {
        let n = list.len();
        for w in list {
            let w = Arc::new(w);
            let k = key(&w.username, w.year);
            self.fresh.insert(k.clone(), w.clone()).await;
            self.stale.insert(k, w).await;
        }
        self.fresh.run_pending_tasks().await;
        self.stale.run_pending_tasks().await;
        n
    }

    /// Load profiles saved by a previous run. Expired ones drop out on their own.
    pub async fn load(&self) {
        let Some(file) = &self.file else { return };
        let Ok(bytes) = tokio::fs::read(file).await else { return };
        let list: Vec<Wrapped> = match serde_json::from_slice(&bytes) {
            Ok(l) => l,
            Err(e) => {
                tracing::warn!(error = %e, "ignoring unreadable cache file");
                return;
            }
        };
        let n = self.insert_many(list).await;
        tracing::info!(loaded = n, fresh = self.fresh.entry_count(), kept = self.stale.entry_count(), "cache restored from disk");
    }

    /// Save every known profile (the stale tier holds all of them). Atomic: temp file + rename.
    pub async fn save(&self) {
        let Some(file) = self.file.clone() else { return };
        let all: Vec<Arc<Wrapped>> = self.stale.iter().map(|(_, v)| v).collect();
        let result = tokio::task::spawn_blocking(move || -> std::io::Result<usize> {
            let bytes = serde_json::to_vec(&all).map_err(std::io::Error::other)?;
            let tmp = file.with_extension("tmp");
            std::fs::write(&tmp, bytes)?;
            std::fs::rename(&tmp, &file)?;
            Ok(all.len())
        })
        .await;
        match result {
            Ok(Ok(n)) => tracing::debug!(saved = n, "cache saved"),
            Ok(Err(e)) => tracing::warn!(error = %e, "could not save cache"),
            Err(e) => tracing::warn!(error = %e, "cache save task failed"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{compute, mock};

    fn profile(name: &str, age_secs: i64) -> Arc<Wrapped> {
        let mut w = compute::build(mock::profile(name, 2026), 2026);
        w.generated_at -= age_secs;
        Arc::new(w)
    }

    #[tokio::test]
    async fn expiry_uses_real_age_and_survives_restart() {
        let dir = std::env::temp_dir().join(format!("lcw-store-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("cache.json");
        let day = Duration::from_secs(86_400);

        let a = Store::new(day, day * 7, 100, Some(file.clone()));
        a.remember(profile("recent", 3_600)).await; // 1h old
        a.remember(profile("older", 2 * 86_400)).await; // 2 days old
        a.save().await;

        let b = Store::new(day, day * 7, 100, Some(file));
        b.load().await;
        assert!(b.fresh.get(&key("recent", 2026)).await.is_some());
        assert!(b.fresh.get(&key("older", 2026)).await.is_none(), "older than 24h is not fresh");
        assert!(b.stale.get(&key("older", 2026)).await.is_some(), "but still usable as a fallback");
        std::fs::remove_dir_all(dir).ok();
    }
}
