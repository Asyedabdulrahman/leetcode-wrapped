//! Rotating proxy pool for outbound requests to LeetCode.
//!
//! Every request goes out through an "exit": one of your proxies, or the server's own
//! connection ("direct"). For each attempt the pool:
//!
//! 1. picks the next exit that isn't cooling down (round-robin, skipping ones already
//!    tried for this request);
//! 2. sends the request and classifies the answer ([`classify`]):
//!    - `Ok`: 2xx with JSON;
//!    - `RateLimited`: HTTP 429 (honours `Retry-After`);
//!    - `Blocked`: HTTP 403/407, or a challenge/captcha page instead of JSON;
//!    - `Transient`: timeout, connection reset/refused, 5xx;
//!    - `Fatal`: any other 4xx, which is the request's fault, so no retry and no penalty;
//! 3. updates that exit's health: rate-limited and blocked exits cool down (doubling on
//!    repeat strikes, capped); flaky exits cool down after N failures in a row;
//! 4. on failure, waits with exponential backoff + jitter and retries on the next exit.
//!
//! When every exit is cooling down, it fails fast with [`PoolError::AllCoolingDown`], so
//! callers can serve cached data instead of waiting.
//!
//! Captchas are only detected, never solved: the exit is rested and the request moves on.
//! Credentials in proxy URLs are never logged or shown in status output.
//!
//! Usage:
//! ```ignore
//! let pool = ProxyPool::new(PoolConfig { proxies: vec!["http://user:pass@1.2.3.4:8080".into()], ..Default::default() })?;
//! let resp = pool
//!     .execute(|client| client.post("https://leetcode.com/graphql").json(&body))
//!     .await?;
//! println!("{} via {} after {} attempt(s)", resp.status, resp.via, resp.attempts);
//! let data: MyType = serde_json::from_slice(&resp.body)?;
//! ```

use std::{
    sync::{
        atomic::{AtomicUsize, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};

use serde_json::json;

// ---------- configuration ----------

#[derive(Clone, Debug)]
pub struct PoolConfig {
    /// Proxy URLs: `http://host:port`, `http://user:pass@host:port`, `socks5://…`, `socks5h://…`.
    pub proxies: Vec<String>,
    /// Also use the server's own connection as one exit.
    pub include_direct: bool,
    pub timeout: Duration,
    pub connect_timeout: Duration,
    pub user_agent: String,
    /// Attempts per request, each on a different exit where possible.
    pub max_attempts: u32,
    /// Backoff before retry n: random between half and all of min(max, base * 2^(n-1)).
    pub backoff_base: Duration,
    pub backoff_max: Duration,
    /// Rest after a 429 (or longer, if `Retry-After` says so). Doubles per repeat strike.
    pub rate_limit_cooldown: Duration,
    /// Rest after a 403 / challenge page. Doubles per repeat strike.
    pub block_cooldown: Duration,
    /// Rest after `transient_threshold` timeouts/resets in a row.
    pub transient_cooldown: Duration,
    pub transient_threshold: u32,
    /// Upper bound for any cooldown.
    pub max_cooldown: Duration,
}

impl Default for PoolConfig {
    fn default() -> Self {
        Self {
            proxies: vec![],
            include_direct: true,
            timeout: Duration::from_secs(10),
            connect_timeout: Duration::from_secs(5),
            user_agent: "leetwrapped.in (+https://leetwrapped.in)".into(),
            max_attempts: 4,
            backoff_base: Duration::from_millis(500),
            backoff_max: Duration::from_secs(8),
            rate_limit_cooldown: Duration::from_secs(5 * 60),
            block_cooldown: Duration::from_secs(30 * 60),
            transient_cooldown: Duration::from_secs(60),
            transient_threshold: 3,
            max_cooldown: Duration::from_secs(6 * 3600),
        }
    }
}

// ---------- classification ----------

#[derive(Debug, Clone, PartialEq)]
pub enum Outcome {
    Ok,
    RateLimited { retry_after: Option<Duration> },
    Blocked(String),
    Transient(String),
    Fatal(String),
}

const CHALLENGE_MARKERS: &[&str] = &[
    "just a moment",
    "cf-chl",
    "challenge-platform",
    "cf-browser-verification",
    "attention required",
    "captcha",
    "access denied",
    "are you a robot",
];

/// True when a body looks like a bot challenge / captcha page rather than API data.
pub fn looks_like_challenge(body: &[u8]) -> bool {
    let head = &body[..body.len().min(8 * 1024)];
    let text = String::from_utf8_lossy(head).to_lowercase();
    CHALLENGE_MARKERS.iter().any(|m| text.contains(m))
}

/// Decide what an HTTP answer means for the exit that produced it.
pub fn classify(status: u16, content_type: Option<&str>, body: &[u8], retry_after: Option<Duration>) -> Outcome {
    let is_json = content_type.is_some_and(|c| c.contains("json"));
    match status {
        200..=299 if is_json => Outcome::Ok,
        200..=299 if looks_like_challenge(body) => Outcome::Blocked("challenge page".into()),
        200..=299 => Outcome::Blocked(format!("unexpected {} instead of JSON", content_type.unwrap_or("body"))),
        429 => Outcome::RateLimited { retry_after },
        403 => Outcome::Blocked(if looks_like_challenge(body) { "403 challenge page".into() } else { "HTTP 403".into() }),
        407 => Outcome::Blocked("proxy authentication failed (407)".into()),
        500..=599 if looks_like_challenge(body) => Outcome::Blocked(format!("{status} challenge page")),
        500..=599 => Outcome::Transient(format!("HTTP {status}")),
        _ => Outcome::Fatal(format!("HTTP {status}")),
    }
}

fn describe_error(e: &reqwest::Error) -> String {
    let kind = if e.is_timeout() {
        "timeout"
    } else if e.is_connect() {
        "connection failed"
    } else if e.is_body() || e.is_decode() {
        "connection dropped while reading"
    } else {
        "request error"
    };
    // reqwest's message can contain the proxy URL; keep only the kind plus the root cause.
    let mut root: &dyn std::error::Error = e;
    while let Some(src) = root.source() {
        root = src;
    }
    format!("{kind}: {}", redact_text(&root.to_string()))
}

/// Replace `user:pass@` in any URL-looking text.
fn redact_text(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for word in s.split_inclusive(char::is_whitespace) {
        if let (Some(scheme), Some(at)) = (word.find("://"), word.find('@')) {
            if at > scheme {
                out.push_str(&word[..scheme + 3]);
                out.push_str("***@");
                out.push_str(&word[at + 1..]);
                continue;
            }
        }
        out.push_str(word);
    }
    out
}

/// `scheme://host:port` with credentials removed: safe for logs and /api/health.
pub fn label_for(proxy_url: &str) -> String {
    match reqwest::Url::parse(proxy_url) {
        Ok(u) => format!(
            "{}://{}{}",
            u.scheme(),
            u.host_str().unwrap_or("?"),
            u.port().map(|p| format!(":{p}")).unwrap_or_default()
        ),
        Err(_) => "invalid-proxy-url".into(),
    }
}

// ---------- exits and health ----------

#[derive(Default, Debug)]
struct Health {
    strikes: u32,
    consecutive_transient: u32,
    cooldown_until: Option<Instant>,
    successes: u64,
    failures: u64,
    last_error: Option<String>,
}

struct Exit {
    label: String,
    client: reqwest::Client,
    health: Mutex<Health>,
}

#[derive(Debug, Clone, thiserror::Error)]
pub enum PoolError {
    #[error("every exit is cooling down; next one free in {0}s")]
    AllCoolingDown(u64),
    #[error("gave up after {attempts} attempt(s): {last}")]
    Exhausted { attempts: u32, last: String },
    #[error("request rejected: {0}")]
    Fatal(String),
}

#[derive(Debug)]
pub struct PoolResponse {
    #[allow(dead_code)] // part of the public API; LeetCode calls only need the body
    pub status: u16,
    pub body: Vec<u8>,
    /// Label of the exit that succeeded (credentials removed).
    pub via: String,
    pub attempts: u32,
}

pub struct ProxyPool {
    exits: Vec<Exit>,
    cursor: AtomicUsize,
    cfg: PoolConfig,
}

impl ProxyPool {
    pub fn new(cfg: PoolConfig) -> Result<Self, String> {
        let base = || {
            reqwest::Client::builder()
                .timeout(cfg.timeout)
                .connect_timeout(cfg.connect_timeout)
                .user_agent(cfg.user_agent.clone())
                .gzip(true)
                .pool_max_idle_per_host(4)
        };
        let mut exits = Vec::new();
        for url in &cfg.proxies {
            let label = label_for(url);
            let proxy = match reqwest::Proxy::all(url.as_str()) {
                Ok(p) => p,
                Err(e) => {
                    tracing::warn!(proxy = %label, error = %redact_text(&e.to_string()), "skipping invalid proxy");
                    continue;
                }
            };
            let client = base().proxy(proxy).build().map_err(|e| redact_text(&e.to_string()))?;
            exits.push(Exit { label, client, health: Mutex::default() });
        }
        if cfg.include_direct || exits.is_empty() {
            if !cfg.include_direct {
                tracing::warn!("no usable proxies configured; using the direct connection");
            }
            let client = base().build().map_err(|e| e.to_string())?;
            exits.push(Exit { label: "direct".into(), client, health: Mutex::default() });
        }
        tracing::info!(exits = exits.len(), labels = ?exits.iter().map(|e| e.label.as_str()).collect::<Vec<_>>(), "proxy pool ready");
        Ok(Self { exits, cursor: AtomicUsize::new(0), cfg })
    }

    #[allow(dead_code)] // public API
    pub fn len(&self) -> usize {
        self.exits.len()
    }

    /// Next exit that isn't cooling down, preferring ones not yet tried for this request.
    /// Err(seconds until the soonest exit is free) when all are cooling down.
    fn pick(&self, tried: &[usize]) -> Result<usize, u64> {
        let n = self.exits.len();
        let start = self.cursor.fetch_add(1, Ordering::Relaxed);
        let now = Instant::now();
        let free = |i: usize| {
            let h = self.exits[i].health.lock().unwrap();
            h.cooldown_until.is_none_or(|t| t <= now)
        };
        let order = (0..n).map(|k| (start + k) % n);
        if let Some(i) = order.clone().find(|&i| !tried.contains(&i) && free(i)) {
            return Ok(i);
        }
        if let Some(i) = order.clone().find(|&i| free(i)) {
            return Ok(i); // every free exit was already tried: reuse one
        }
        Err(self.secs_until_free(now))
    }

    fn secs_until_free(&self, now: Instant) -> u64 {
        self.exits
            .iter()
            .filter_map(|e| e.health.lock().unwrap().cooldown_until)
            .map(|t| t.saturating_duration_since(now).as_secs().max(1))
            .min()
            .unwrap_or(1)
    }

    fn backoff(&self, retry: u32) -> Duration {
        let exp = self.cfg.backoff_base.saturating_mul(2u32.saturating_pow(retry.saturating_sub(1).min(16)));
        let cap = exp.min(self.cfg.backoff_max).as_millis() as u64;
        Duration::from_millis(cap / 2 + fastrand::u64(0..=cap / 2))
    }

    fn report(&self, idx: usize, outcome: &Outcome) {
        let exit = &self.exits[idx];
        let mut h = exit.health.lock().unwrap();
        let escalate = |base: Duration, strikes: u32| {
            base.saturating_mul(2u32.saturating_pow(strikes.saturating_sub(1).min(16))).min(self.cfg.max_cooldown)
        };
        let cooldown = match outcome {
            Outcome::Ok => {
                if h.strikes > 0 {
                    tracing::info!(exit = %exit.label, "exit healthy again");
                }
                h.successes += 1;
                h.strikes = 0;
                h.consecutive_transient = 0;
                h.cooldown_until = None;
                return;
            }
            Outcome::Fatal(_) => return, // the request's fault, not the exit's
            Outcome::RateLimited { retry_after } => {
                h.strikes += 1;
                let d = escalate(self.cfg.rate_limit_cooldown, h.strikes);
                Some(retry_after.map_or(d, |r| r.max(d)).min(self.cfg.max_cooldown))
            }
            Outcome::Blocked(_) => {
                h.strikes += 1;
                Some(escalate(self.cfg.block_cooldown, h.strikes))
            }
            Outcome::Transient(_) => {
                h.consecutive_transient += 1;
                if h.consecutive_transient >= self.cfg.transient_threshold {
                    h.consecutive_transient = 0;
                    Some(self.cfg.transient_cooldown)
                } else {
                    None
                }
            }
        };
        h.failures += 1;
        h.last_error = Some(match outcome {
            Outcome::RateLimited { .. } => "rate limited (429)".into(),
            Outcome::Blocked(r) | Outcome::Transient(r) | Outcome::Fatal(r) => r.clone(),
            Outcome::Ok => unreachable!(),
        });
        if let Some(d) = cooldown {
            h.cooldown_until = Some(Instant::now() + d);
            tracing::warn!(exit = %exit.label, reason = ?h.last_error, cooldown_secs = d.as_secs(), strikes = h.strikes, "exit cooling down");
        }
    }

    /// Send a request through the pool, rotating exits and retrying as described in the
    /// module docs. `build` is called once per attempt with that exit's client.
    pub async fn execute<F>(&self, build: F) -> Result<PoolResponse, PoolError>
    where
        F: Fn(&reqwest::Client) -> reqwest::RequestBuilder,
    {
        let mut tried: Vec<usize> = Vec::new();
        let mut last = String::from("no attempt made");

        for attempt in 1..=self.cfg.max_attempts.max(1) {
            if attempt > 1 {
                tokio::time::sleep(self.backoff(attempt - 1)).await;
            }
            let idx = match self.pick(&tried) {
                Ok(i) => i,
                Err(secs) => return Err(PoolError::AllCoolingDown(secs)),
            };
            tried.push(idx);
            let exit = &self.exits[idx];

            let outcome = match build(&exit.client).send().await {
                Err(e) => Outcome::Transient(describe_error(&e)),
                Ok(resp) => {
                    let status = resp.status().as_u16();
                    let content_type = resp
                        .headers()
                        .get(reqwest::header::CONTENT_TYPE)
                        .and_then(|v| v.to_str().ok())
                        .map(str::to_owned);
                    let retry_after = resp
                        .headers()
                        .get(reqwest::header::RETRY_AFTER)
                        .and_then(|v| v.to_str().ok())
                        .and_then(|v| v.trim().parse::<u64>().ok())
                        .map(Duration::from_secs);
                    match resp.bytes().await {
                        Err(e) => Outcome::Transient(describe_error(&e)),
                        Ok(body) => match classify(status, content_type.as_deref(), &body, retry_after) {
                            Outcome::Ok => {
                                self.report(idx, &Outcome::Ok);
                                return Ok(PoolResponse { status, body: body.to_vec(), via: exit.label.clone(), attempts: attempt });
                            }
                            Outcome::Fatal(r) => return Err(PoolError::Fatal(r)),
                            other => other,
                        },
                    }
                }
            };

            self.report(idx, &outcome);
            last = format!("{}: {}", exit.label, self.exits[idx].health.lock().unwrap().last_error.clone().unwrap_or_default());
            tracing::warn!(exit = %exit.label, attempt, outcome = ?outcome, "LeetCode request failed; rotating to next exit");
        }

        Err(PoolError::Exhausted { attempts: self.cfg.max_attempts.max(1), last })
    }

    /// True when no exit can be used right now. Some(seconds until one is free).
    pub fn all_cooling(&self) -> Option<u64> {
        let now = Instant::now();
        let any_free = self.exits.iter().any(|e| e.health.lock().unwrap().cooldown_until.is_none_or(|t| t <= now));
        (!any_free).then(|| self.secs_until_free(now))
    }

    /// Health of every exit, for /api/health. No credentials.
    pub fn status(&self) -> serde_json::Value {
        let now = Instant::now();
        let exits: Vec<_> = self
            .exits
            .iter()
            .map(|e| {
                let h = e.health.lock().unwrap();
                let cooling = h.cooldown_until.filter(|t| *t > now).map(|t| t.duration_since(now).as_secs());
                json!({
                    "exit": e.label,
                    "state": if cooling.is_some() { "cooling" } else { "ok" },
                    "cooldownSecs": cooling,
                    "strikes": h.strikes,
                    "successes": h.successes,
                    "failures": h.failures,
                    "lastError": h.last_error,
                })
            })
            .collect();
        let available = exits.iter().filter(|e| e["state"] == "ok").count();
        json!({
            "state": if available == 0 { "paused" } else if available < exits.len() { "degraded" } else { "ok" },
            "available": available,
            "total": exits.len(),
            "exits": exits,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pool(n_proxies: usize) -> ProxyPool {
        ProxyPool::new(PoolConfig {
            proxies: (0..n_proxies).map(|i| format!("http://user:secret@10.0.0.{i}:8080")).collect(),
            include_direct: false,
            rate_limit_cooldown: Duration::from_secs(60),
            block_cooldown: Duration::from_secs(600),
            max_cooldown: Duration::from_secs(1000),
            ..Default::default()
        })
        .unwrap()
    }

    #[test]
    fn classifies_answers() {
        let json = Some("application/json; charset=utf-8");
        let html = Some("text/html");
        assert_eq!(classify(200, json, b"{}", None), Outcome::Ok);
        assert!(matches!(classify(200, html, b"<title>Just a moment...</title>", None), Outcome::Blocked(_)));
        assert!(matches!(classify(200, html, b"<html>hello</html>", None), Outcome::Blocked(_)));
        assert_eq!(
            classify(429, json, b"", Some(Duration::from_secs(30))),
            Outcome::RateLimited { retry_after: Some(Duration::from_secs(30)) }
        );
        assert!(matches!(classify(403, html, b"Attention Required! | Cloudflare", None), Outcome::Blocked(r) if r.contains("challenge")));
        assert!(matches!(classify(407, None, b"", None), Outcome::Blocked(_)));
        assert!(matches!(classify(503, html, b"cf-chl-bypass", None), Outcome::Blocked(_)));
        assert!(matches!(classify(502, html, b"bad gateway", None), Outcome::Transient(_)));
        assert!(matches!(classify(400, json, b"{}", None), Outcome::Fatal(_)));
    }

    #[test]
    fn labels_and_logs_never_contain_credentials() {
        assert_eq!(label_for("http://user:secret@1.2.3.4:8080"), "http://1.2.3.4:8080");
        assert_eq!(label_for("socks5h://u:p@proxy.example.com:1080"), "socks5h://proxy.example.com:1080");
        let t = redact_text("error connecting to http://user:secret@1.2.3.4:8080 refused");
        assert!(!t.contains("secret"), "{t}");
        let p = pool(2);
        assert!(!p.status().to_string().contains("secret"));
    }

    #[test]
    fn rotates_round_robin_and_skips_tried() {
        let p = pool(3);
        let a = p.pick(&[]).unwrap();
        let b = p.pick(&[a]).unwrap();
        let c = p.pick(&[a, b]).unwrap();
        let mut all = vec![a, b, c];
        all.sort();
        assert_eq!(all, vec![0, 1, 2]);
        // All tried: an exit is reused instead of failing.
        assert!(p.pick(&[0, 1, 2]).is_ok());
    }

    #[test]
    fn cooldowns_escalate_and_reset() {
        let p = pool(2);
        p.report(0, &Outcome::RateLimited { retry_after: None });
        assert!(p.pick(&[]).unwrap() == 1 && p.pick(&[]).unwrap() == 1, "cooling exit is skipped");
        let cd = |p: &ProxyPool, i: usize| {
            p.exits[i].health.lock().unwrap().cooldown_until.unwrap().duration_since(Instant::now()).as_secs()
        };
        assert!((59..=60).contains(&cd(&p, 0)));
        p.report(0, &Outcome::RateLimited { retry_after: None });
        assert!((119..=120).contains(&cd(&p, 0)), "second strike doubles");
        p.report(0, &Outcome::RateLimited { retry_after: Some(Duration::from_secs(500)) });
        assert!((499..=500).contains(&cd(&p, 0)), "Retry-After wins when longer");
        p.report(1, &Outcome::Blocked("HTTP 403".into()));
        p.report(1, &Outcome::Blocked("HTTP 403".into()));
        assert!((999..=1000).contains(&cd(&p, 1)), "capped at max_cooldown");

        assert!(p.all_cooling().is_some());
        assert!(matches!(p.pick(&[]), Err(s) if s >= 499));
        assert_eq!(p.status()["state"], "paused");

        p.report(0, &Outcome::Ok);
        assert!(p.all_cooling().is_none());
        assert_eq!(p.status()["state"], "degraded");
        assert_eq!(p.exits[0].health.lock().unwrap().strikes, 0);
    }

    #[test]
    fn transient_errors_cool_down_after_threshold() {
        let p = pool(1);
        p.report(0, &Outcome::Transient("timeout".into()));
        p.report(0, &Outcome::Transient("timeout".into()));
        assert!(p.all_cooling().is_none());
        p.report(0, &Outcome::Transient("timeout".into()));
        assert!(p.all_cooling().is_some());
    }

    #[test]
    fn backoff_grows_with_jitter_and_cap() {
        let p = pool(1);
        for _ in 0..50 {
            let d1 = p.backoff(1).as_millis();
            assert!((250..=500).contains(&d1), "{d1}");
            let d3 = p.backoff(3).as_millis();
            assert!((1000..=2000).contains(&d3), "{d3}");
            assert!(p.backoff(20).as_millis() <= 8000);
        }
    }

    #[test]
    fn invalid_proxies_are_skipped_and_direct_is_fallback() {
        let p = ProxyPool::new(PoolConfig { proxies: vec!["not a url".into()], include_direct: false, ..Default::default() }).unwrap();
        assert_eq!(p.len(), 1);
        assert_eq!(p.status()["exits"][0]["exit"], "direct");
    }
}
