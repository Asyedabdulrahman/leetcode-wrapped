//! LeetCode GraphQL client: raw response types, a global concurrency cap and request
//! pacing, with every request sent through the rotating proxy pool (proxy.rs).

use std::{sync::Arc, time::Duration};

use serde::Deserialize;
use serde_json::json;
use tokio::sync::Semaphore;

use crate::{
    config::Config,
    error::FetchError,
    proxy::{PoolError, ProxyPool},
};

/// `{CALENDAR}` is replaced with the calendar selection, or with nothing for users who
/// keep their submission calendar private (see [`LeetCodeClient::fetch`]).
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
    {CALENDAR}
  }
  userContestRanking(username: $username) {
    attendedContestsCount rating globalRanking topPercentage
  }
  userContestRankingHistory(username: $username) {
    attended rating contest { title startTime }
  }
}"#;

const CALENDAR: &str = "userCalendar(year: $year) { activeYears streak totalActiveDays submissionCalendar }";

fn query(with_calendar: bool) -> String {
    if with_calendar {
        QUERY.replace("{CALENDAR}", CALENDAR)
    } else {
        // GraphQL rejects a declared-but-unused variable, so drop `$year` too.
        QUERY.replace("{CALENDAR}", "").replace(", $year: Int", "")
    }
}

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
    #[serde(default)]
    pub path: Vec<serde_json::Value>,
}

impl GqlError {
    /// LeetCode refuses `userCalendar` for users with a private calendar. GraphQL then
    /// nulls the whole `matchedUser`, which would otherwise look like a missing user.
    fn is_private_calendar(&self) -> bool {
        self.path.iter().any(|p| p.as_str() == Some("userCalendar"))
            || self.message.to_lowercase().contains("calendar")
    }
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

// ---------- client ----------

/// Talks to LeetCode through the rotating [`ProxyPool`]. On top of the pool's per-exit
/// health and retries, it keeps two global limits that hold however many exits you have:
/// at most `max_upstream_concurrency` requests in flight, at least `min_interval` apart.
#[derive(Clone)]
pub struct LeetCodeClient {
    url: String,
    permits: Arc<Semaphore>,
    queue_wait: Duration,
    /// Earliest moment the next request may start (spaces requests out evenly).
    next_slot: Arc<tokio::sync::Mutex<tokio::time::Instant>>,
    min_interval: Duration,
    pub pool: Arc<ProxyPool>,
}

impl LeetCodeClient {
    pub fn new(cfg: &Config) -> Self {
        let pool = ProxyPool::new(cfg.pool_config()).expect("proxy pool");
        Self {
            url: cfg.upstream_url.clone(),
            permits: Arc::new(Semaphore::new(cfg.max_upstream_concurrency.max(1))),
            queue_wait: cfg.queue_wait,
            next_slot: Arc::new(tokio::sync::Mutex::new(tokio::time::Instant::now())),
            min_interval: cfg.min_upstream_interval,
            pool: Arc::new(pool),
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
    /// - `Paused` right away when every exit is cooling down (callers serve cached data).
    /// - `Busy` after waiting `queue_wait` for a free slot.
    /// - Otherwise the pool rotates exits and retries with backoff (see proxy.rs).
    /// - Users with a private submission calendar get a second query without the calendar,
    ///   so they still get a wrap (minus the year heatmap stats).
    pub async fn fetch(&self, username: &str, year: i32) -> Result<RawProfile, FetchError> {
        let parsed = self.send(username, year, true).await?;
        let private_calendar = parsed.data.as_ref().map_or(true, |d| d.matched_user.is_none())
            && parsed.errors.iter().any(GqlError::is_private_calendar);
        if private_calendar {
            tracing::info!(username, "private calendar; refetching without it");
            return interpret(self.send(username, year, false).await?);
        }
        interpret(parsed)
    }

    async fn send(&self, username: &str, year: i32, with_calendar: bool) -> Result<GqlResponse, FetchError> {
        if let Some(secs) = self.pool.all_cooling() {
            return Err(FetchError::Paused(secs));
        }
        let _permit = match tokio::time::timeout(self.queue_wait, self.permits.acquire()).await {
            Ok(Ok(p)) => p,
            Ok(Err(_)) => return Err(FetchError::Upstream("shutting down".into())),
            Err(_) => return Err(FetchError::Busy),
        };
        self.pace().await;

        let variables = if with_calendar {
            json!({ "username": username, "year": year })
        } else {
            json!({ "username": username })
        };
        let body = json!({ "query": query(with_calendar), "variables": variables });
        let resp = self
            .pool
            .execute(|client| {
                client
                    .post(&self.url)
                    .header("Referer", "https://leetcode.com")
                    .header("Content-Type", "application/json")
                    .json(&body)
            })
            .await
            .map_err(|e| match e {
                PoolError::AllCoolingDown(secs) => FetchError::Paused(secs),
                // Ran out of attempts and now nothing is usable: treat as paused.
                PoolError::Exhausted { .. } if self.pool.all_cooling().is_some() => {
                    FetchError::Paused(self.pool.all_cooling().unwrap_or(60))
                }
                other => FetchError::Upstream(other.to_string()),
            })?;

        if resp.attempts > 1 {
            tracing::info!(via = %resp.via, attempts = resp.attempts, "LeetCode request succeeded after rotating");
        }
        serde_json::from_slice(&resp.body).map_err(|e| FetchError::Upstream(format!("decode: {e}")))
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
    fn missing_user_is_not_found() {
        let resp: GqlResponse = serde_json::from_str(
            r#"{"data":{"matchedUser":null,"userContestRanking":null,"userContestRankingHistory":null},
                "errors":[{"message":"That user does not exist."}]}"#,
        )
        .unwrap();
        assert!(matches!(interpret(resp), Err(FetchError::NotFound)));
    }

    #[test]
    fn private_calendar_is_detected() {
        let resp: GqlResponse = serde_json::from_str(
            r#"{"data":{"matchedUser":null,"userContestRanking":null,"userContestRankingHistory":[]},
                "errors":[{"message":"no permission to check the calendar.","path":["matchedUser","userCalendar"]}]}"#,
        )
        .unwrap();
        assert!(resp.errors.iter().any(GqlError::is_private_calendar));
        assert!(!query(false).contains("userCalendar"));
        assert!(!query(false).contains("$year"));
        assert!(query(true).contains("userCalendar"));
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
