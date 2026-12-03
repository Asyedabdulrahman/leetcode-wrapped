//! Site counters for the landing page ("N unwrapping right now", "N+ wrapped"),
//! plus a fixed-window per-IP rate limiter. In memory, optionally saved to a file.

use std::{
    collections::{HashMap, HashSet, VecDeque},
    net::IpAddr,
    path::PathBuf,
    sync::Mutex,
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};

const ACTIVE_WINDOW: Duration = Duration::from_secs(300);
const RECENT_MAX: usize = 24;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecentUser {
    pub username: String,
    pub avatar: Option<String>,
}

#[derive(Default, Serialize, Deserialize)]
struct Persisted {
    wrapped: Vec<String>,
    recent: VecDeque<RecentUser>,
}

pub struct SiteStats {
    active: Mutex<HashMap<IpAddr, Instant>>,
    wrapped: Mutex<HashSet<String>>,
    recent: Mutex<VecDeque<RecentUser>>,
    limiter: Mutex<HashMap<IpAddr, (u32, Instant)>>,
    limit_per_min: u32,
    file: Option<PathBuf>,
}

impl SiteStats {
    pub fn load(file: Option<PathBuf>, limit_per_min: u32) -> Self {
        let p: Persisted = file
            .as_ref()
            .and_then(|f| std::fs::read(f).ok())
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        Self {
            active: Mutex::default(),
            wrapped: Mutex::new(p.wrapped.into_iter().collect()),
            recent: Mutex::new(p.recent),
            limiter: Mutex::default(),
            limit_per_min,
            file,
        }
    }

    pub fn touch(&self, ip: IpAddr) {
        self.active.lock().unwrap().insert(ip, Instant::now());
    }

    /// Returns false when the IP has exceeded its per-minute budget.
    pub fn allow(&self, ip: IpAddr) -> bool {
        let mut map = self.limiter.lock().unwrap();
        let now = Instant::now();
        let entry = map.entry(ip).or_insert((0, now));
        if now.duration_since(entry.1) >= Duration::from_secs(60) {
            *entry = (0, now);
        }
        entry.0 += 1;
        entry.0 <= self.limit_per_min
    }

    pub fn record_wrap(&self, username: &str, avatar: Option<String>) {
        let key = username.to_lowercase();
        let new = self.wrapped.lock().unwrap().insert(key.clone());
        let mut recent = self.recent.lock().unwrap();
        recent.retain(|u| u.username.to_lowercase() != key);
        recent.push_front(RecentUser { username: username.to_string(), avatar });
        recent.truncate(RECENT_MAX);
        if new {
            tracing::debug!(username, "first wrap");
        }
    }

    pub fn snapshot(&self) -> (usize, usize, Vec<RecentUser>) {
        let now = Instant::now();
        let active = self.active.lock().unwrap().values().filter(|t| now.duration_since(**t) < ACTIVE_WINDOW).count();
        let total = self.wrapped.lock().unwrap().len();
        let recent = self.recent.lock().unwrap().iter().cloned().collect();
        (active, total, recent)
    }

    /// Drop stale entries so memory stays bounded.
    pub fn prune(&self) {
        let now = Instant::now();
        self.active.lock().unwrap().retain(|_, t| now.duration_since(*t) < ACTIVE_WINDOW);
        self.limiter.lock().unwrap().retain(|_, (_, t)| now.duration_since(*t) < Duration::from_secs(60));
    }

    pub async fn save(&self) {
        let Some(file) = &self.file else { return };
        let p = Persisted {
            wrapped: self.wrapped.lock().unwrap().iter().cloned().collect(),
            recent: self.recent.lock().unwrap().clone(),
        };
        let Ok(bytes) = serde_json::to_vec(&p) else { return };
        // Write to a temp file then rename, so a crash never leaves a half-written file.
        let tmp = file.with_extension("tmp");
        if let Err(e) = tokio::fs::write(&tmp, bytes).await {
            tracing::warn!(error = %e, "could not write stats");
            return;
        }
        if let Err(e) = tokio::fs::rename(&tmp, file).await {
            tracing::warn!(error = %e, "could not save stats");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rate_limit_window() {
        let s = SiteStats::load(None, 2);
        let ip: IpAddr = "1.2.3.4".parse().unwrap();
        assert!(s.allow(ip));
        assert!(s.allow(ip));
        assert!(!s.allow(ip));
    }

    #[test]
    fn wraps_are_unique() {
        let s = SiteStats::load(None, 10);
        s.record_wrap("Alice", None);
        s.record_wrap("alice", None);
        s.record_wrap("bob", None);
        let (_, total, recent) = s.snapshot();
        assert_eq!(total, 2);
        assert_eq!(recent[0].username, "bob");
        assert_eq!(recent.len(), 2);
    }
}
