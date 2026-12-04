//! LeetCode GraphQL client: raw response types, a concurrency cap, request pacing,
//! retries, and a circuit breaker that backs off when LeetCode says "slow down".

use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use serde::Deserialize;
use serde_json::json;
use tokio::sync::Semaphore;

use crate::{config::Config, error::FetchError};

const QUERY: &str = r#"
query wrapped($username: String!, $year: Int) {
  matchedUser(username: $username) {
    username
    profile { realName userAvatar ranking }
    submitStats: submitStatsGlobal { acSubmissionNum { difficulty count } }
    languageProblemCount { languageName problemsSolved }
    tagProblemCounts {
      advanced { tagName problemsSolved }
      intermediate { tagName problemsSolved }
      fundamental { tagName problemsSolved }
    }
    userCalendar(year: $year) { activeYears streak totalActiveDays submissionCalendar }
  }
  userContestRanking(username: $username) {
    attendedContestsCount rating globalRanking topPercentage
  }
  userContestRankingHistory(username: $username) {
    attended rating contest { title startTime }
  }
}"#;

// ---------- raw types (shape of LeetCode's response) ----------

#[derive(Debug, Clone, Deserialize)]
pub struct GqlResponse {
    pub data: Option<RawProfile>,
    #[serde(default)]
    pub errors: Vec<GqlError>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GqlError {
    #[serde(default)]
    pub message: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RawProfile {
    pub matched_user: Option<MatchedUser>,
    pub user_contest_ranking: Option<ContestRanking>,
    #[serde(default)]
    pub user_contest_ranking_history: Option<Vec<ContestHistoryEntry>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchedUser {
    pub username: String,
    #[serde(default)]
    pub profile: Profile,
    #[serde(default)]
    pub submit_stats: SubmitStats,
    #[serde(default)]
    pub language_problem_count: Vec<LangCount>,
    #[serde(default)]
    pub tag_problem_counts: TagCounts,
    pub user_calendar: Option<Calendar>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub real_name: Option<String>,
    pub user_avatar: Option<String>,
    pub ranking: Option<u64>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmitStats {
    #[serde(default)]
    pub ac_submission_num: Vec<DiffCount>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DiffCount {
    pub difficulty: String,
    pub count: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LangCount {
    pub language_name: String,
    pub problems_solved: u64,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct TagCounts {
    #[serde(default)]
    pub advanced: Vec<TagCount>,
    #[serde(default)]
    pub intermediate: Vec<TagCount>,
    #[serde(default)]
    pub fundamental: Vec<TagCount>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagCount {
    pub tag_name: String,
    pub problems_solved: u64,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)] // kept for parity with the API response
pub struct Calendar {
    #[serde(default)]
    pub active_years: Vec<i32>,
    #[serde(default)]
    pub streak: u32,
    #[serde(default)]
    pub total_active_days: u32,
    /// JSON string: {"<unix seconds at UTC midnight>": count, ...}
    #[serde(default)]
    pub submission_calendar: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContestRanking {
    #[serde(default)]
    pub attended_contests_count: u32,
    pub rating: f64,
    pub global_ranking: Option<u64>,
    pub top_percentage: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ContestHistoryEntry {
    pub attended: bool,
    pub rating: f64,
    pub contest: ContestInfo,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct ContestInfo {
    pub title: String,
    pub start_time: i64,
}

// ---------- circuit breaker ----------

/// Stops all calls to LeetCode for a while when it signals "slow down"
/// (HTTP 403/429 or a challenge page instead of JSON). Each block in a row doubles
/// the pause, up to a maximum; one successful call resets it. While paused, the API
/// keeps serving cached profiles and tells new visitors to come back later.
pub struct Breaker {
    state: Mutex<BreakerState>,
    base: Duration,
    max: Duration,
}

#[derive(Default)]
struct BreakerState {
    open_until: Option<Instant>,
    strikes: u32,
    total_blocks: u64,
    last_reason: Option<String>,
}

impl Breaker {
    pub fn new(base: Duration, max: Duration) -> Self {
        Self { state: Mutex::default(), base, max }
    }

    /// Ok if calls are allowed, otherwise the seconds left in the pause.
    pub fn check(&self) -> Result<(), u64> {
        let st = self.state.lock().unwrap();
        match st.open_until {
            Some(t) if t > Instant::now() => Err(t.duration_since(Instant::now()).as_secs().max(1)),
            _ => Ok(()),
        }
    }

    pub fn trip(&self, reason: String) -> u64 {
        let mut st = self.state.lock().unwrap();
        // Several in-flight requests can fail together; count that as one block.
        if let Some(t) = st.open_until {
            if t > Instant::now() {
                return t.duration_since(Instant::now()).as_secs().max(1);
            }
        }
        st.strikes += 1;
        st.total_blocks += 1;
        let factor = 2u32.saturating_pow(st.strikes.saturating_sub(1).min(16));
        let pause = self.base.saturating_mul(factor).min(self.max);
        st.open_until = Some(Instant::now() + pause);
        tracing::error!(
            reason = %reason,
            pause_secs = pause.as_secs(),
            strikes = st.strikes,
            "LeetCode is limiting us; pausing upstream calls (cached profiles are still served)"
        );
        st.last_reason = Some(reason);
        pause.as_secs()
    }

    pub fn success(&self) {
        let mut st = self.state.lock().unwrap();
        if st.strikes > 0 {
            tracing::info!("LeetCode calls are working again");
        }
        st.strikes = 0;
        st.open_until = None;
    }

    pub fn status(&self) -> serde_json::Value {
        let st = self.state.lock().unwrap();
        let paused_for = st
            .open_until
            .filter(|t| *t > Instant::now())
            .map(|t| t.duration_since(Instant::now()).as_secs());
        json!({
            "state": if paused_for.is_some() { "paused" } else { "ok" },
            "pausedForSecs": paused_for,
            "strikes": st.strikes,
            "totalBlocks": st.total_blocks,
            "lastReason": st.last_reason,
        })
    }
}

// ---------- client ----------

#[derive(Clone)]
pub struct LeetCodeClient {
    http: reqwest::Client,
    url: String,
    permits: Arc<Semaphore>,
    queue_wait: Duration,
    /// Earliest moment the next request may start (spaces requests out evenly).
    next_slot: Arc<tokio::sync::Mutex<tokio::time::Instant>>,
    min_interval: Duration,
    pub breaker: Arc<Breaker>,
}

impl LeetCodeClient {
    pub fn new(cfg: &Config) -> Self {
        let http = reqwest::Client::builder()
            .timeout(cfg.upstream_timeout)
            .connect_timeout(Duration::from_secs(5))
            .pool_max_idle_per_host(cfg.max_upstream_concurrency)
            .user_agent(cfg.user_agent.clone())
            .gzip(true)
            .build()
            .expect("http client");
        Self {
            http,
            url: cfg.upstream_url.clone(),
            permits: Arc::new(Semaphore::new(cfg.max_upstream_concurrency.max(1))),
            queue_wait: cfg.queue_wait,
            next_slot: Arc::new(tokio::sync::Mutex::new(tokio::time::Instant::now())),
            min_interval: cfg.min_upstream_interval,
            breaker: Arc::new(Breaker::new(cfg.block_pause, cfg.max_block_pause)),
        }
    }

    /// Wait until at least `min_interval` has passed since the previous request started.
    async fn pace(&self) {
        let mut next = self.next_slot.lock().await;
        let now = tokio::time::Instant::now();
        if *next > now {
            tokio::time::sleep_until(*next).await;
        }
        *next = (*next).max(now) + self.min_interval;
    }

    /// Fetch a profile.
    /// - Fails fast with `Paused` while LeetCode has told us to slow down.
    /// - Waits at most `queue_wait` for a free slot, then fails with `Busy`.
    /// - Retries network errors and 5xx with backoff, but never retries a 403/429:
    ///   that trips the breaker instead of hammering LeetCode.
    pub async fn fetch(&self, username: &str, year: i32) -> Result<RawProfile, FetchError> {
        self.breaker.check().map_err(FetchError::Paused)?;
        let _permit = match tokio::time::timeout(self.queue_wait, self.permits.acquire()).await {
            Ok(Ok(p)) => p,
            Ok(Err(_)) => return Err(FetchError::Upstream("shutting down".into())),
            Err(_) => return Err(FetchError::Busy),
        };

        let body = json!({ "query": QUERY, "variables": { "username": username, "year": year } });
        let mut last_err = String::new();

        for attempt in 0..3u32 {
            if attempt > 0 {
                tokio::time::sleep(Duration::from_millis(500 * 2u64.pow(attempt - 1))).await;
            }
            // The breaker may have tripped while we were queued or backing off.
            self.breaker.check().map_err(FetchError::Paused)?;
            self.pace().await;

            let res = self
                .http
                .post(&self.url)
                .header("Referer", "https://leetcode.com")
                .header("Content-Type", "application/json")
                .json(&body)
                .send()
                .await;

            let resp = match res {
                Ok(r) => r,
                Err(e) => {
                    last_err = e.to_string();
                    continue;
                }
            };

            let status = resp.status();
            if status.as_u16() == 403 || status.as_u16() == 429 {
                let secs = self.breaker.trip(format!("HTTP {status}"));
                return Err(FetchError::Paused(secs));
            }
            if status.is_server_error() {
                last_err = format!("status {status}");
                continue;
            }
            if !status.is_success() {
                return Err(FetchError::Upstream(format!("status {status}")));
            }

            let is_json = resp
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .is_some_and(|v| v.contains("json"));
            if !is_json {
                // An HTML page with a 200 is a bot challenge, not data.
                let secs = self.breaker.trip("challenge page instead of JSON".into());
                return Err(FetchError::Paused(secs));
            }

            let parsed: GqlResponse = resp
                .json()
                .await
                .map_err(|e| FetchError::Upstream(format!("decode: {e}")))?;
            self.breaker.success();
            return interpret(parsed);
        }
        Err(FetchError::Upstream(last_err))
    }
}

fn interpret(resp: GqlResponse) -> Result<RawProfile, FetchError> {
    let user_missing = resp
        .errors
        .iter()
        .any(|e| e.message.to_lowercase().contains("does not exist"));
    match resp.data {
        Some(data) if data.matched_user.is_some() => Ok(data),
        Some(_) => Err(FetchError::NotFound),
        None if user_missing => Err(FetchError::NotFound),
        None => Err(FetchError::Upstream(
            resp.errors.first().map(|e| e.message.clone()).unwrap_or_else(|| "empty response".into()),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn full_queue_fails_fast_with_busy() {
        let mut cfg = Config::from_env();
        cfg.max_upstream_concurrency = 1;
        cfg.queue_wait = Duration::from_millis(50);
        cfg.upstream_url = "http://127.0.0.1:9/never".into();
        let client = LeetCodeClient::new(&cfg);
        let _held = client.permits.clone().acquire_owned().await.unwrap(); // every slot busy
        let t0 = std::time::Instant::now();
        assert!(matches!(client.fetch("someone", 2026).await, Err(FetchError::Busy)));
        assert!(t0.elapsed() < Duration::from_secs(1));
    }

    #[test]
    fn breaker_pauses_and_escalates() {
        let b = Breaker::new(Duration::from_secs(60), Duration::from_secs(150));
        assert!(b.check().is_ok());
        let first = b.trip("HTTP 429".into());
        assert!((59..=60).contains(&first));
        assert!(b.check().is_err());
        // A second failure while already paused doesn't stack.
        assert_eq!(b.trip("HTTP 429".into()) <= 60, true);
        // Force the pause to end, then block again: pause doubles (capped at max).
        b.state.lock().unwrap().open_until = Some(Instant::now());
        assert!(b.check().is_ok());
        let second = b.trip("HTTP 403".into());
        assert!((119..=120).contains(&second));
        b.state.lock().unwrap().open_until = Some(Instant::now());
        assert!((149..=150).contains(&b.trip("again".into())));
        b.success();
        assert!(b.check().is_ok());
        assert_eq!(b.status()["strikes"], 0);
    }

    #[test]
    fn missing_user_is_not_found() {
        let resp: GqlResponse = serde_json::from_str(
            r#"{"data":{"matchedUser":null,"userContestRanking":null,"userContestRankingHistory":null},
                "errors":[{"message":"That user does not exist."}]}"#,
        )
        .unwrap();
        assert!(matches!(interpret(resp), Err(FetchError::NotFound)));
    }

    #[test]
    fn parses_full_shape() {
        let resp: GqlResponse = serde_json::from_str(
            r#"{"data":{"matchedUser":{"username":"a","profile":{"realName":"A","userAvatar":null,"ranking":10},
              "submitStats":{"acSubmissionNum":[{"difficulty":"All","count":3}]},
              "languageProblemCount":[{"languageName":"Rust","problemsSolved":3}],
              "tagProblemCounts":{"advanced":[],"intermediate":[],"fundamental":[{"tagName":"Array","problemsSolved":3}]},
              "userCalendar":{"activeYears":[2026],"streak":1,"totalActiveDays":1,"submissionCalendar":"{\"1767225600\": 2}"}},
              "userContestRanking":null,"userContestRankingHistory":[]}}"#,
        )
        .unwrap();
        let p = interpret(resp).unwrap();
        assert_eq!(p.matched_user.unwrap().username, "a");
    }
}
