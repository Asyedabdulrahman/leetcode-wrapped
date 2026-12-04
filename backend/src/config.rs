use std::{env, path::PathBuf, time::Duration};

/// Runtime configuration, read from environment variables.
#[derive(Clone, Debug)]
pub struct Config {
    pub port: u16,
    pub upstream_url: String,
    pub cache_ttl: Duration,
    pub stale_ttl: Duration,
    pub cache_file: Option<PathBuf>,
    pub cache_capacity: u64,
    pub not_found_ttl: Duration,
    pub max_upstream_concurrency: usize,
    pub queue_wait: Duration,
    pub min_upstream_interval: Duration,
    pub block_pause: Duration,
    pub max_block_pause: Duration,
    pub user_agent: String,
    pub upstream_timeout: Duration,
    pub allowed_origins: Vec<String>,
    pub mock: bool,
    pub rate_limit_per_min: u32,
    pub trust_proxy: bool,
    pub real_ip_header: Option<String>,
    pub stats_file: Option<PathBuf>,
}

fn var<T: std::str::FromStr>(key: &str, default: T) -> T {
    env::var(key).ok().and_then(|v| v.parse().ok()).unwrap_or(default)
}

impl Config {
    pub fn from_env() -> Self {
        let origins = env::var("ALLOWED_ORIGINS").unwrap_or_else(|_| "http://localhost:3000".into());
        Self {
            port: var("PORT", 8080),
            upstream_url: env::var("LEETCODE_GRAPHQL_URL")
                .unwrap_or_else(|_| "https://leetcode.com/graphql".into()),
            cache_ttl: Duration::from_secs(var("CACHE_TTL_SECS", 24 * 3600)),
            stale_ttl: Duration::from_secs(var("STALE_TTL_SECS", 7 * 24 * 3600)),
            cache_file: env::var("CACHE_FILE").ok().filter(|s| !s.is_empty()).map(PathBuf::from),
            cache_capacity: var("CACHE_CAPACITY", 50_000),
            not_found_ttl: Duration::from_secs(var("NOT_FOUND_TTL_SECS", 600)),
            max_upstream_concurrency: var("MAX_UPSTREAM_CONCURRENCY", 4),
            queue_wait: Duration::from_secs(var("QUEUE_WAIT_SECS", 15)),
            min_upstream_interval: Duration::from_millis(var("MIN_UPSTREAM_INTERVAL_MS", 250)),
            block_pause: Duration::from_secs(var("BLOCK_PAUSE_SECS", 15 * 60)),
            max_block_pause: Duration::from_secs(var("MAX_BLOCK_PAUSE_SECS", 2 * 3600)),
            user_agent: env::var("UPSTREAM_USER_AGENT")
                .ok()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| "leetwrapped.in (+https://leetwrapped.in)".into()),
            upstream_timeout: Duration::from_secs(var("UPSTREAM_TIMEOUT_SECS", 10)),
            allowed_origins: origins
                .split(',')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect(),
            mock: matches!(env::var("MOCK_MODE").as_deref(), Ok("1") | Ok("true")),
            rate_limit_per_min: var("RATE_LIMIT_PER_MIN", 30),
            trust_proxy: matches!(env::var("TRUST_PROXY").as_deref(), Ok("1") | Ok("true")),
            real_ip_header: env::var("REAL_IP_HEADER")
                .ok()
                .map(|h| h.trim().to_ascii_lowercase())
                .filter(|h| !h.is_empty()),
            stats_file: env::var("STATS_FILE").ok().map(PathBuf::from),
        }
    }
}
