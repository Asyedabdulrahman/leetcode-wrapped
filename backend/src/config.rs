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
    /// Rotating proxy settings (see proxy.rs).
    pub proxies: Vec<String>,
    pub proxy_include_direct: Option<bool>,
    pub max_attempts: u32,
    pub backoff_base: Duration,
    pub backoff_max: Duration,
    pub rate_limit_cooldown: Duration,
    pub block_cooldown: Duration,
    pub transient_cooldown: Duration,
    pub transient_threshold: u32,
    pub max_cooldown: Duration,
    pub user_agent: String,
    pub upstream_timeout: Duration,
    pub allowed_origins: Vec<String>,
    /// Secret for private reports (ad clicks). Unset = reports are disabled.
    pub admin_key: Option<String>,
    pub mock: bool,
    pub rate_limit_per_min: u32,
    pub trust_proxy: bool,
    pub real_ip_header: Option<String>,
    pub stats_file: Option<PathBuf>,
    pub database_url: Option<String>,
}

/// Proxies from PROXY_URLS (comma or newline separated) and PROXY_FILE (one per line).
/// Blank lines and lines starting with # are ignored.
fn proxy_list() -> Vec<String> {
    let mut raw = env::var("PROXY_URLS").unwrap_or_default();
    if let Ok(path) = env::var("PROXY_FILE") {
        match std::fs::read_to_string(&path) {
            Ok(text) => {
                raw.push('\n');
                raw.push_str(&text);
            }
            Err(e) => eprintln!("PROXY_FILE {path} could not be read: {e}"),
        }
    }
    let mut out: Vec<String> = Vec::new();
    for p in raw.split([',', '\n']).map(str::trim) {
        if !p.is_empty() && !p.starts_with('#') && !out.iter().any(|x| x == p) {
            out.push(p.to_string());
        }
    }
    out
}

fn var<T: std::str::FromStr>(key: &str, default: T) -> T {
    env::var(key).ok().and_then(|v| v.parse().ok()).unwrap_or(default)
}

impl Config {
    pub fn pool_config(&self) -> crate::proxy::PoolConfig {
        crate::proxy::PoolConfig {
            proxies: self.proxies.clone(),
            include_direct: self.proxy_include_direct.unwrap_or(self.proxies.is_empty()),
            timeout: self.upstream_timeout,
            connect_timeout: Duration::from_secs(5),
            user_agent: self.user_agent.clone(),
            max_attempts: self.max_attempts,
            backoff_base: self.backoff_base,
            backoff_max: self.backoff_max,
            rate_limit_cooldown: self.rate_limit_cooldown,
            block_cooldown: self.block_cooldown,
            transient_cooldown: self.transient_cooldown,
            transient_threshold: self.transient_threshold,
            max_cooldown: self.max_cooldown,
        }
    }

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
            proxies: proxy_list(),
            proxy_include_direct: match env::var("PROXY_INCLUDE_DIRECT").as_deref() {
                Ok("1") | Ok("true") => Some(true),
                Ok("0") | Ok("false") => Some(false),
                _ => None, // auto: direct only when no proxies are configured
            },
            max_attempts: var("UPSTREAM_MAX_ATTEMPTS", 4),
            backoff_base: Duration::from_millis(var("BACKOFF_BASE_MS", 500)),
            backoff_max: Duration::from_millis(var("BACKOFF_MAX_MS", 8_000)),
            rate_limit_cooldown: Duration::from_secs(var("RATE_LIMIT_COOLDOWN_SECS", 5 * 60)),
            block_cooldown: Duration::from_secs(var("BLOCK_COOLDOWN_SECS", 30 * 60)),
            transient_cooldown: Duration::from_secs(var("TRANSIENT_COOLDOWN_SECS", 60)),
            transient_threshold: var("TRANSIENT_THRESHOLD", 3),
            max_cooldown: Duration::from_secs(var("MAX_COOLDOWN_SECS", 6 * 3600)),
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
            admin_key: env::var("ADMIN_KEY").ok().map(|k| k.trim().to_string()).filter(|k| k.len() >= 8),
            mock: matches!(env::var("MOCK_MODE").as_deref(), Ok("1") | Ok("true")),
            rate_limit_per_min: var("RATE_LIMIT_PER_MIN", 30),
            trust_proxy: matches!(env::var("TRUST_PROXY").as_deref(), Ok("1") | Ok("true")),
            real_ip_header: env::var("REAL_IP_HEADER")
                .ok()
                .map(|h| h.trim().to_ascii_lowercase())
                .filter(|h| !h.is_empty()),
            stats_file: env::var("STATS_FILE").ok().map(PathBuf::from),
            database_url: match env::var("DATABASE_URL") {
                Ok(v) if v.trim().is_empty() || matches!(v.trim(), "off" | "none") => None,
                Ok(v) => Some(v),
                Err(_) => Some("sqlite:data/leetwrapped.db".into()),
            },
        }
    }
}
