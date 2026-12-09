//! Site counters for the landing page ("N unwrapping right now", "N+ wrapped"),
//! plus a fixed-window per-IP rate limiter. In memory, optionally saved to a file.

use std::{
    collections::{HashMap, HashSet, VecDeque},
    net::IpAddr,
    path::PathBuf,
    sync::Mutex,
    time::{Duration, Instant},
};

use chrono::Utc;
use serde::{Deserialize, Serialize};

const ACTIVE_WINDOW: Duration = Duration::from_secs(300);
const ACTIVE_MAX: usize = 50_000;
const LIMITER_MAX: usize = 50_000;
const RECENT_MAX: usize = 100;
const EVENTS_MAX: usize = 5000;
const FEED_MAX: usize = 6;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VisitEvent {
    pub ts: i64,
    pub country: String,
    pub source: String,
    pub device: String,
    pub action: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct BucketCount {
    pub name: String,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct WindowStats {
    pub total: usize,
    pub countries: Vec<BucketCount>,
    pub sources: Vec<BucketCount>,
    pub devices: Vec<BucketCount>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TelemetrySnapshot {
    pub live: WindowStats,
    pub today: WindowStats,
    pub week: WindowStats,
    pub month: WindowStats,
    pub feed: Vec<VisitEvent>,
}

#[derive(Clone)]
struct ActiveMeta {
    seen: Instant,
    country: String,
    source: String,
    device: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecentUser {
    pub username: String,
    pub avatar: Option<String>,
    #[serde(default)]
    pub country: Option<String>,
    #[serde(default, rename = "wrappedAt")]
    pub wrapped_at: i64,
}

#[derive(Default, Serialize, Deserialize)]
struct Persisted {
    wrapped: Vec<String>,
    recent: VecDeque<RecentUser>,
}

#[derive(Clone, Copy)]
struct WindowEntry {
    prev: u32,
    curr: u32,
    start: Instant,
}

/// Bounded sliding-window rate limiter preventing boundary bursts and memory exhaustion.
struct SlidingLimiter {
    map: Mutex<HashMap<IpAddr, WindowEntry>>,
    limit: u32,
    max_entries: usize,
}

impl SlidingLimiter {
    fn new(limit: u32, max_entries: usize) -> Self {
        Self { map: Mutex::default(), limit, max_entries }
    }

    fn check(&self, ip: IpAddr, cost: u32) -> Result<(), u64> {
        self.check_at(ip, cost, Instant::now())
    }

    fn check_at(&self, ip: IpAddr, cost: u32, now: Instant) -> Result<(), u64> {
        let mut map = self.map.lock().unwrap();
        if !map.contains_key(&ip) && map.len() >= self.max_entries {
            map.retain(|_, e| now.duration_since(e.start) < Duration::from_secs(120));
            if map.len() >= self.max_entries {
                if let Some(oldest) = map.iter().min_by_key(|(_, e)| e.start).map(|(k, _)| *k) {
                    map.remove(&oldest);
                }
            }
        }

        let entry = map.entry(ip).or_insert(WindowEntry { prev: 0, curr: 0, start: now });
        let mut elapsed = now.duration_since(entry.start).as_secs_f64();
        if elapsed >= 120.0 {
            *entry = WindowEntry { prev: 0, curr: 0, start: now };
            elapsed = 0.0;
        } else if elapsed >= 60.0 {
            entry.prev = entry.curr;
            entry.curr = 0;
            entry.start += Duration::from_secs(60);
            elapsed -= 60.0;
        }

        let weight = ((60.0 - elapsed) / 60.0).clamp(0.0, 1.0);
        let effective = (entry.prev as f64) * weight + (entry.curr as f64);
        if effective + (cost as f64) > (self.limit as f64) {
            let retry_secs = (60.0 - elapsed).ceil().clamp(1.0, 60.0) as u64;
            return Err(retry_secs);
        }

        entry.curr = entry.curr.saturating_add(cost);
        Ok(())
    }

    fn prune(&self, now: Instant) {
        self.map.lock().unwrap().retain(|_, e| now.duration_since(e.start) < Duration::from_secs(120));
    }
}

pub struct SiteStats {
    active: Mutex<HashMap<IpAddr, ActiveMeta>>,
    wrapped: Mutex<HashSet<String>>,
    recent: Mutex<VecDeque<RecentUser>>,
    events: Mutex<VecDeque<VisitEvent>>,
    api_limiter: SlidingLimiter,
    miss_limiter: SlidingLimiter,
    read_limiter: SlidingLimiter,
    file: Option<PathBuf>,
}

impl SiteStats {
    pub fn load(file: Option<PathBuf>, limit_per_min: u32) -> Self {
        let p: Persisted = file
            .as_ref()
            .and_then(|f| std::fs::read(f).ok())
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        let miss_limit = (limit_per_min / 2).clamp(6, 20).min(limit_per_min.max(1));
        let read_limit = limit_per_min.saturating_mul(4).max(120);
        Self {
            active: Mutex::default(),
            wrapped: Mutex::new(p.wrapped.into_iter().collect()),
            recent: Mutex::new(p.recent),
            events: Mutex::default(),
            api_limiter: SlidingLimiter::new(limit_per_min, LIMITER_MAX),
            miss_limiter: SlidingLimiter::new(miss_limit, LIMITER_MAX),
            read_limiter: SlidingLimiter::new(read_limit, LIMITER_MAX),
            file,
        }
    }

    pub fn hydrate_events(&self, events: Vec<VisitEvent>) {
        let mut ev = self.events.lock().unwrap();
        if ev.is_empty() {
            *ev = events.into_iter().take(EVENTS_MAX).collect();
        }
    }

    pub fn hydrate(&self, wrapped: Vec<String>, recent: Vec<RecentUser>) {
        let mut w_set = self.wrapped.lock().unwrap();
        for name in wrapped {
            w_set.insert(name);
        }
        let mut r_list = self.recent.lock().unwrap();
        if r_list.is_empty() {
            *r_list = recent.into_iter().take(RECENT_MAX).collect();
        }
    }

    /// Records an active visitor; returns `Some(VisitEvent)` when a new session begins.
    pub fn touch_meta(&self, ip: IpAddr, country: &str, source: &str, device: &str) -> Option<VisitEvent> {
        let now = Instant::now();
        let mut active = self.active.lock().unwrap();
        if !active.contains_key(&ip) && active.len() >= ACTIVE_MAX {
            active.retain(|_, m| now.duration_since(m.seen) < ACTIVE_WINDOW);
            if active.len() >= ACTIVE_MAX {
                if let Some(oldest) = active.iter().min_by_key(|(_, m)| m.seen).map(|(k, _)| *k) {
                    active.remove(&oldest);
                }
            }
        }
        let is_new_session = match active.get(&ip) {
            Some(prev) => now.duration_since(prev.seen) >= ACTIVE_WINDOW,
            None => true,
        };
        let keep_source = active.get(&ip).map(|p| p.source.clone()).filter(|s| s != "Direct");
        let resolved_source = if source != "Direct" {
            source.to_string()
        } else {
            keep_source.unwrap_or_else(|| "Direct".to_string())
        };
        active.insert(
            ip,
            ActiveMeta {
                seen: now,
                country: country.to_string(),
                source: resolved_source.clone(),
                device: device.to_string(),
            },
        );
        drop(active);

        if is_new_session {
            let ev = VisitEvent {
                ts: Utc::now().timestamp(),
                country: country.to_string(),
                source: resolved_source,
                device: device.to_string(),
                action: "visited".to_string(),
            };
            self.push_event(ev.clone());
            Some(ev)
        } else {
            None
        }
    }

    pub fn record_activity(&self, country: &str, source: &str, device: &str, action: &str) -> VisitEvent {
        let ev = VisitEvent {
            ts: Utc::now().timestamp(),
            country: country.to_string(),
            source: source.to_string(),
            device: device.to_string(),
            action: action.to_string(),
        };
        self.push_event(ev.clone());
        ev
    }

    fn push_event(&self, ev: VisitEvent) {
        let mut events = self.events.lock().unwrap();
        events.push_front(ev);
        events.truncate(EVENTS_MAX);
    }

    #[allow(dead_code)]
    pub fn touch(&self, ip: IpAddr) {
        let _ = self.touch_meta(ip, "Unknown", "Direct", "Desktop");
    }

    /// Per-IP API rate check (sliding window) with request cost (`1` for wrapped, `2` for compare).
    pub fn allow_api(&self, ip: IpAddr, cost: u32) -> Result<(), u64> {
        self.api_limiter.check(ip, cost)
    }

    /// Stricter per-IP check when a request misses the fresh cache and hits upstream LeetCode.
    pub fn allow_miss(&self, ip: IpAddr) -> Result<(), u64> {
        self.miss_limiter.check(ip, 1)
    }

    /// Read endpoint limit (`/api/stats`, `/api/health`) to prevent polling abuse.
    pub fn allow_read(&self, ip: IpAddr) -> Result<(), u64> {
        self.read_limiter.check(ip, 1)
    }

    #[cfg(test)]
    pub fn allow(&self, ip: IpAddr) -> bool {
        self.allow_api(ip, 1).is_ok()
    }

    pub fn record_wrap(&self, username: &str, avatar: Option<String>, country: Option<String>) {
        let key = username.to_lowercase();
        let new = self.wrapped.lock().unwrap().insert(key.clone());
        let mut recent = self.recent.lock().unwrap();
        recent.retain(|u| u.username.to_lowercase() != key);
        recent.push_front(RecentUser {
            username: username.to_string(),
            avatar,
            country: country.filter(|c| c != "Unknown"),
            wrapped_at: Utc::now().timestamp(),
        });
        recent.truncate(RECENT_MAX);
        if new {
            tracing::debug!(username, "first wrap");
        }
    }

    pub fn snapshot(&self) -> (usize, usize, Vec<RecentUser>) {
        let now = Instant::now();
        let active = self.active.lock().unwrap().values().filter(|m| now.duration_since(m.seen) < ACTIVE_WINDOW).count();
        let total = self.wrapped.lock().unwrap().len();
        let recent = self.recent.lock().unwrap().iter().cloned().collect();
        (active, total, recent)
    }

    pub fn telemetry(&self) -> TelemetrySnapshot {
        let now_inst = Instant::now();
        let now_ts = Utc::now().timestamp();

        let active_rows: Vec<(String, String, String)> = {
            let active = self.active.lock().unwrap();
            active
                .values()
                .filter(|m| now_inst.duration_since(m.seen) < ACTIVE_WINDOW)
                .map(|m| (m.country.clone(), m.source.clone(), m.device.clone()))
                .collect()
        };
        let live = aggregate_rows(active_rows.iter().map(|(c, s, d)| (c.as_str(), s.as_str(), d.as_str())));

        let events = self.events.lock().unwrap();
        let today = aggregate_events(&events, now_ts - 86_400);
        let week = aggregate_events(&events, now_ts - 7 * 86_400);
        let month = aggregate_events(&events, now_ts - 30 * 86_400);
        let feed = events
            .iter()
            .filter(|e| e.country != "Unknown")
            .take(FEED_MAX)
            .cloned()
            .collect();

        TelemetrySnapshot { live, today, week, month, feed }
    }

    /// Drop stale entries so memory stays bounded.
    pub fn prune(&self) {
        let now = Instant::now();
        self.active.lock().unwrap().retain(|_, m| now.duration_since(m.seen) < ACTIVE_WINDOW);
        let cutoff = Utc::now().timestamp() - 30 * 86_400;
        self.events.lock().unwrap().retain(|e| e.ts >= cutoff);
        self.api_limiter.prune(now);
        self.miss_limiter.prune(now);
        self.read_limiter.prune(now);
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

fn aggregate_events(events: &VecDeque<VisitEvent>, min_ts: i64) -> WindowStats {
    aggregate_rows(
        events
            .iter()
            .filter(|e| e.ts >= min_ts)
            .map(|e| (e.country.as_str(), e.source.as_str(), e.device.as_str())),
    )
}

fn aggregate_rows<'a>(rows: impl Iterator<Item = (&'a str, &'a str, &'a str)>) -> WindowStats {
    let mut total = 0usize;
    let mut c_map: HashMap<&'a str, usize> = HashMap::new();
    let mut s_map: HashMap<&'a str, usize> = HashMap::new();
    let mut d_map: HashMap<&'a str, usize> = HashMap::new();

    for (country, source, device) in rows {
        total += 1;
        if country != "Unknown" {
            *c_map.entry(country).or_default() += 1;
        }
        *s_map.entry(source).or_default() += 1;
        *d_map.entry(device).or_default() += 1;
    }

    let to_sorted = |map: HashMap<&'a str, usize>, limit: usize| -> Vec<BucketCount> {
        let mut v: Vec<BucketCount> = map
            .into_iter()
            .map(|(name, count)| BucketCount { name: name.to_string(), count })
            .collect();
        v.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.name.cmp(&b.name)));
        v.truncate(limit);
        v
    };

    WindowStats {
        total,
        countries: to_sorted(c_map, 12),
        sources: to_sorted(s_map, 6),
        devices: to_sorted(d_map, 3),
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
    fn sliding_window_prevents_boundary_burst() {
        let lim = SlidingLimiter::new(4, 100);
        let ip: IpAddr = "1.2.3.4".parse().unwrap();
        let t0 = Instant::now();
        // Use full budget of 4 right at t0
        for _ in 0..4 {
            assert!(lim.check_at(ip, 1, t0).is_ok());
        }
        // 75s later (15s into next window): prev weight is 0.75 * 4 = 3, so only 1 slot allowed, not 4!
        let t1 = t0 + Duration::from_secs(75);
        assert!(lim.check_at(ip, 1, t1).is_ok());
        assert!(lim.check_at(ip, 1, t1).is_err());
    }

    #[test]
    fn limiter_evicts_when_at_capacity() {
        let lim = SlidingLimiter::new(10, 2);
        let t0 = Instant::now();
        assert!(lim.check_at("1.1.1.1".parse().unwrap(), 1, t0).is_ok());
        assert!(lim.check_at("2.2.2.2".parse().unwrap(), 1, t0 + Duration::from_secs(1)).is_ok());
        assert!(lim.check_at("3.3.3.3".parse().unwrap(), 1, t0 + Duration::from_secs(2)).is_ok());
        assert_eq!(lim.map.lock().unwrap().len(), 2);
    }

    #[test]
    fn miss_budget_is_stricter_than_api_limit() {
        let s = SiteStats::load(None, 30);
        let ip: IpAddr = "5.6.7.8".parse().unwrap();
        for _ in 0..15 {
            assert!(s.allow_miss(ip).is_ok());
        }
        assert!(s.allow_miss(ip).is_err());
        assert!(s.allow_api(ip, 1).is_ok());
    }

    #[test]
    fn wraps_are_unique() {
        let s = SiteStats::load(None, 10);
        s.record_wrap("Alice", None, Some("IN".into()));
        s.record_wrap("alice", None, Some("IN".into()));
        s.record_wrap("bob", None, None);
        let (_, total, recent) = s.snapshot();
        assert_eq!(total, 2);
        assert_eq!(recent[0].username, "bob");
        assert_eq!(recent.len(), 2);
        assert_eq!(recent[1].country.as_deref(), Some("IN"));
    }
}
