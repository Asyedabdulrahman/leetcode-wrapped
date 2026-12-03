//! Deterministic fake profiles for MOCK_MODE (local development and demos).
//! Produces the same raw shape as LeetCode, so the real compute path runs.

use chrono::{Datelike, NaiveDate, Utc};

use crate::leetcode::*;

struct Rng(u64);
impl Rng {
    fn new(seed: &str) -> Self {
        // FNV-1a
        let mut h: u64 = 0xcbf29ce484222325;
        for b in seed.to_lowercase().bytes() {
            h ^= b as u64;
            h = h.wrapping_mul(0x100000001b3);
        }
        Self(h | 1)
    }
    fn next(&mut self) -> u64 {
        // xorshift64*
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545F4914F6CDD1D)
    }
    fn range(&mut self, lo: u64, hi: u64) -> u64 {
        lo + self.next() % (hi - lo + 1)
    }
    fn chance(&mut self, p: f64) -> bool {
        (self.next() % 10_000) as f64 / 10_000.0 < p
    }
}

pub fn profile(username: &str, year: i32) -> RawProfile {
    let mut r = Rng::new(username);
    let intensity = 0.15 + (r.range(0, 75) as f64) / 100.0; // 0.15..0.90 chance of being active

    // Calendar: active in streaky bursts, never in the future.
    let today = Utc::now().date_naive();
    let mut cal = serde_json::Map::new();
    let mut d = NaiveDate::from_ymd_opt(year, 1, 1).unwrap();
    let mut active = false;
    while d.year() == year && d <= today {
        if r.chance(if active { 0.88 } else { intensity * 0.5 }) {
            active = true;
            let count = r.range(1, 6) + if r.chance(0.08) { r.range(5, 20) } else { 0 };
            let ts = d.and_hms_opt(0, 0, 0).unwrap().and_utc().timestamp();
            cal.insert(ts.to_string(), count.into());
        } else {
            active = false;
        }
        d = d.succ_opt().unwrap();
    }

    let easy = r.range(20, 400);
    let medium = r.range(10, 700);
    let hard = r.range(0, 250);
    let total = easy + medium + hard;

    let all_langs = ["Python3", "C++", "Java", "JavaScript", "TypeScript", "Go", "Rust", "C#", "Kotlin", "Swift"];
    let mut langs = Vec::new();
    let mut remaining = total;
    let n = r.range(2, 5) as usize;
    let start = r.range(0, all_langs.len() as u64 - 1) as usize;
    for i in 0..n {
        let take = if i == n - 1 { remaining } else { remaining * r.range(45, 80) / 100 };
        remaining -= take;
        langs.push(LangCount { language_name: all_langs[(start + i * 3) % all_langs.len()].into(), problems_solved: take });
    }

    let tag = |name: &str, r: &mut Rng, max: u64| TagCount { tag_name: name.into(), problems_solved: r.range(0, max) };
    let tags = TagCounts {
        advanced: vec![tag("Dynamic Programming", &mut r, 200), tag("Backtracking", &mut r, 60), tag("Union Find", &mut r, 40)],
        intermediate: vec![tag("Hash Table", &mut r, 250), tag("Graph", &mut r, 90), tag("Binary Search", &mut r, 120), tag("Tree", &mut r, 150)],
        fundamental: vec![tag("Array", &mut r, 500), tag("String", &mut r, 300), tag("Sorting", &mut r, 180), tag("Two Pointers", &mut r, 120)],
    };

    let has_contests = r.chance(0.7);
    let (ranking, history) = if has_contests {
        let mut rating = 1450.0 + r.range(0, 300) as f64;
        let mut hist = Vec::new();
        let mut t = NaiveDate::from_ymd_opt(year - 1, 1, 4).unwrap().and_hms_opt(2, 30, 0).unwrap().and_utc().timestamp();
        let now = Utc::now().timestamp();
        while t < now && NaiveDate::from_ymd_opt(year + 1, 1, 1).unwrap().and_hms_opt(0, 0, 0).unwrap().and_utc().timestamp() > t {
            let attended = r.chance(0.55);
            if attended {
                rating += r.range(0, 120) as f64 - 45.0;
            }
            hist.push(ContestHistoryEntry {
                attended,
                rating,
                contest: ContestInfo { title: format!("Weekly Contest {}", 400 + hist.len()), start_time: t },
            });
            t += 7 * 86_400;
        }
        let attended = hist.iter().filter(|h| h.attended).count() as u32;
        let ranking = ContestRanking {
            attended_contests_count: attended,
            rating,
            global_ranking: Some((900_000.0 * (2600.0 - rating.min(2590.0)) / 1200.0) as u64),
            top_percentage: Some(((2700.0 - rating.min(2690.0)) / 15.0 * 10.0).round() / 10.0),
        };
        (Some(ranking), Some(hist))
    } else {
        (None, Some(vec![]))
    };

    RawProfile {
        matched_user: Some(MatchedUser {
            username: username.to_string(),
            profile: Profile {
                real_name: None,
                user_avatar: None,
                ranking: Some(r.range(1_000, 3_000_000)),
            },
            submit_stats: SubmitStats {
                ac_submission_num: vec![
                    DiffCount { difficulty: "All".into(), count: total },
                    DiffCount { difficulty: "Easy".into(), count: easy },
                    DiffCount { difficulty: "Medium".into(), count: medium },
                    DiffCount { difficulty: "Hard".into(), count: hard },
                ],
            },
            language_problem_count: langs,
            tag_problem_counts: tags,
            user_calendar: Some(Calendar {
                active_years: vec![year - 1, year],
                streak: 0,
                total_active_days: cal.len() as u32,
                submission_calendar: serde_json::Value::Object(cal).to_string(),
            }),
        }),
        user_contest_ranking: ranking,
        user_contest_ranking_history: history,
    }
}
