//! LeetCode GraphQL client: raw response types, retries and a concurrency cap
//! so a burst of users never turns into a burst against LeetCode.

use std::{sync::Arc, time::Duration};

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

// ---------- client ----------

#[derive(Clone)]
pub struct LeetCodeClient {
    http: reqwest::Client,
    url: String,
    permits: Arc<Semaphore>,
    queue_wait: Duration,
}

impl LeetCodeClient {
    pub fn new(cfg: &Config) -> Self {
        let http = reqwest::Client::builder()
            .timeout(cfg.upstream_timeout)
            .connect_timeout(Duration::from_secs(5))
            .pool_max_idle_per_host(cfg.max_upstream_concurrency)
            .user_agent("Mozilla/5.0 (compatible; lc-wrapped/0.1)")
            .gzip(true)
            .build()
            .expect("http client");
        Self {
            http,
            url: cfg.upstream_url.clone(),
            permits: Arc::new(Semaphore::new(cfg.max_upstream_concurrency.max(1))),
            queue_wait: cfg.queue_wait,
        }
    }

    /// Fetch a profile, retrying transient failures (timeouts, 429, 5xx) with backoff.
    /// Waits at most `queue_wait` for a free upstream slot, then fails fast with `Busy`
    /// so a traffic spike turns into quick "try again" answers, not minute-long hangs.
    pub async fn fetch(&self, username: &str, year: i32) -> Result<RawProfile, FetchError> {
        let _permit = match tokio::time::timeout(self.queue_wait, self.permits.acquire()).await {
            Ok(Ok(p)) => p,
            Ok(Err(_)) => return Err(FetchError::Upstream("shutting down".into())),
            Err(_) => return Err(FetchError::Busy),
        };

        let body = json!({ "query": QUERY, "variables": { "username": username, "year": year } });
        let mut last_err = String::new();

        for attempt in 0..3u32 {
            if attempt > 0 {
                tokio::time::sleep(Duration::from_millis(400 * 2u64.pow(attempt - 1))).await;
            }
            let res = self
                .http
                .post(&self.url)
                .header("Referer", "https://leetcode.com")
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
            if status.as_u16() == 429 || status.is_server_error() {
                last_err = format!("status {status}");
                continue;
            }
            if !status.is_success() {
                return Err(FetchError::Upstream(format!("status {status}")));
            }

            let parsed: GqlResponse = resp
                .json()
                .await
                .map_err(|e| FetchError::Upstream(format!("decode: {e}")))?;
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
