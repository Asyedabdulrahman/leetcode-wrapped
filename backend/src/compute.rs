//! Turns a raw LeetCode profile into the "Wrapped" summary the frontend renders.
//! Pure functions only, so it is easy to unit test.

use std::collections::HashMap;

use chrono::{DateTime, Datelike, NaiveDate, Utc};
use serde::{Deserialize, Serialize};

use crate::leetcode::RawProfile;

const MONTHS: [&str; 12] = [
    "January", "February", "March", "April", "May", "June", "July", "August", "September",
    "October", "November", "December",
];
/// Index 0 = Sunday, matching JavaScript's Date.getDay() and the heatmap rows.
const WEEKDAYS: [&str; 7] = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wrapped {
    pub username: String,
    pub real_name: Option<String>,
    pub avatar: Option<String>,
    pub year: i32,
    pub generated_at: i64,
    pub solved: Solved,
    pub year_stats: YearStats,
    pub languages: Vec<Lang>,
    pub topics: Vec<Topic>,
    pub ranking: Option<u64>,
    pub contest: Option<ContestSummary>,
    pub power_level: PowerLevel,
    pub active_years: Vec<i32>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Solved {
    pub total: u64,
    pub easy: u64,
    pub medium: u64,
    pub hard: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Peak {
    pub label: String,
    pub count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YearStats {
    pub submissions: u32,
    pub active_days: u32,
    pub longest_streak: u32,
    pub best_month: Option<Peak>,
    pub best_weekday: Option<Peak>,
    pub best_day: Option<Peak>,
    pub monthly: Vec<u32>,
    pub weekdays: Vec<u32>,
    /// One entry per day of the year, Jan 1 first.
    pub daily: Vec<u32>,
    /// Heatmap intensity 0..=4 per day, same indexing as `daily`.
    pub levels: Vec<u8>,
    /// Weekday of Jan 1 (0 = Sunday), so the frontend can lay out the grid.
    pub first_weekday: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Lang {
    pub name: String,
    pub solved: u64,
    pub percent: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Topic {
    pub name: String,
    pub solved: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContestSummary {
    pub rating: f64,
    pub global_ranking: Option<u64>,
    pub top_percentage: Option<f64>,
    pub attended: u32,
    pub contests_this_year: u32,
    pub best_rating_this_year: Option<f64>,
    pub rating_change_this_year: Option<f64>,
    pub history: Vec<RatingPoint>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RatingPoint {
    pub t: i64,
    pub rating: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PowerLevel {
    pub title: String,
    pub tagline: String,
}

pub fn build(raw: RawProfile, year: i32) -> Wrapped {
    let user = raw.matched_user.expect("checked by client");

    let mut solved = Solved::default();
    for d in &user.submit_stats.ac_submission_num {
        match d.difficulty.as_str() {
            "All" => solved.total = d.count,
            "Easy" => solved.easy = d.count,
            "Medium" => solved.medium = d.count,
            "Hard" => solved.hard = d.count,
            _ => {}
        }
    }
    if solved.total == 0 {
        solved.total = solved.easy + solved.medium + solved.hard;
    }

    let calendar = user.user_calendar.clone().unwrap_or_default();
    let year_stats = year_stats(&calendar.submission_calendar, year);

    let languages = languages(&user.language_problem_count);

    let mut topic_map: HashMap<String, u64> = HashMap::new();
    for t in user
        .tag_problem_counts
        .advanced
        .iter()
        .chain(&user.tag_problem_counts.intermediate)
        .chain(&user.tag_problem_counts.fundamental)
    {
        *topic_map.entry(t.tag_name.clone()).or_default() += t.problems_solved;
    }
    let mut topics: Vec<Topic> = topic_map
        .into_iter()
        .filter(|(_, n)| *n > 0)
        .map(|(name, solved)| Topic { name, solved })
        .collect();
    topics.sort_by(|a, b| b.solved.cmp(&a.solved).then(a.name.cmp(&b.name)));
    topics.truncate(6);

    let contest = raw.user_contest_ranking.as_ref().map(|r| {
        let mut history: Vec<RatingPoint> = raw
            .user_contest_ranking_history
            .clone()
            .unwrap_or_default()
            .into_iter()
            .filter(|h| h.attended)
            .map(|h| RatingPoint { t: h.contest.start_time, rating: round1(h.rating) })
            .collect();
        history.sort_by_key(|p| p.t);
        let in_year: Vec<&RatingPoint> = history.iter().filter(|p| year_of(p.t) == Some(year)).collect();
        let before: Option<f64> = history.iter().filter(|p| year_of(p.t).is_some_and(|y| y < year)).last().map(|p| p.rating);
        let best = in_year.iter().map(|p| p.rating).fold(None, |m: Option<f64>, r| Some(m.map_or(r, |m| m.max(r))));
        let change = match (in_year.first(), in_year.last()) {
            (Some(first), Some(last)) => Some(round1(last.rating - before.unwrap_or(first.rating))),
            _ => None,
        };
        ContestSummary {
            rating: round1(r.rating),
            global_ranking: r.global_ranking,
            top_percentage: r.top_percentage,
            attended: r.attended_contests_count,
            contests_this_year: in_year.len() as u32,
            best_rating_this_year: best,
            rating_change_this_year: change,
            history: in_year.into_iter().cloned().collect(),
        }
    });

    let power_level = power_level(&solved, &year_stats, contest.as_ref());

    Wrapped {
        username: user.username,
        real_name: user.profile.real_name.filter(|s| !s.trim().is_empty()),
        avatar: user.profile.user_avatar,
        year,
        generated_at: Utc::now().timestamp(),
        solved,
        year_stats,
        languages,
        topics,
        ranking: user.profile.ranking,
        contest,
        power_level,
        active_years: calendar.active_years,
    }
}

fn round1(x: f64) -> f64 {
    (x * 10.0).round() / 10.0
}

fn year_of(ts: i64) -> Option<i32> {
    DateTime::<Utc>::from_timestamp(ts, 0).map(|d| d.year())
}

fn languages(raw: &[crate::leetcode::LangCount]) -> Vec<Lang> {
    let total: u64 = raw.iter().map(|l| l.problems_solved).sum();
    let mut langs: Vec<Lang> = raw
        .iter()
        .filter(|l| l.problems_solved > 0)
        .map(|l| Lang {
            name: l.language_name.clone(),
            solved: l.problems_solved,
            percent: if total == 0 { 0.0 } else { round1(l.problems_solved as f64 * 100.0 / total as f64) },
        })
        .collect();
    langs.sort_by(|a, b| b.solved.cmp(&a.solved).then(a.name.cmp(&b.name)));
    langs.truncate(6);
    langs
}

pub fn year_stats(calendar_json: &str, year: i32) -> YearStats {
    let start = NaiveDate::from_ymd_opt(year, 1, 1).expect("valid year");
    let end = NaiveDate::from_ymd_opt(year + 1, 1, 1).expect("valid year");
    let days = (end - start).num_days() as usize;
    let mut daily = vec![0u32; days];

    // Malformed calendars are treated as empty rather than failing the request.
    let map: HashMap<String, u64> = serde_json::from_str(calendar_json).unwrap_or_default();
    for (ts, count) in map {
        let Ok(ts) = ts.trim().parse::<i64>() else { continue };
        let Some(date) = DateTime::<Utc>::from_timestamp(ts, 0).map(|d| d.date_naive()) else { continue };
        if date >= start && date < end {
            let idx = (date - start).num_days() as usize;
            daily[idx] = daily[idx].saturating_add(count.min(u32::MAX as u64) as u32);
        }
    }

    let mut monthly = vec![0u32; 12];
    let mut weekdays = vec![0u32; 7];
    let mut submissions = 0u32;
    let mut active_days = 0u32;
    let mut longest = 0u32;
    let mut run = 0u32;
    let mut best_day: Option<(usize, u32)> = None;

    for (i, &c) in daily.iter().enumerate() {
        let date = start + chrono::Days::new(i as u64);
        submissions = submissions.saturating_add(c);
        monthly[date.month0() as usize] += c;
        weekdays[date.weekday().num_days_from_sunday() as usize] += c;
        if c > 0 {
            active_days += 1;
            run += 1;
            longest = longest.max(run);
            if best_day.is_none_or(|(_, b)| c > b) {
                best_day = Some((i, c));
            }
        } else {
            run = 0;
        }
    }

    let peak = |values: &[u32], names: &[&str]| -> Option<Peak> {
        let (i, &max) = values.iter().enumerate().max_by(|a, b| a.1.cmp(b.1).then(b.0.cmp(&a.0)))?;
        (max > 0).then(|| Peak { label: names[i].to_string(), count: max })
    };

    YearStats {
        submissions,
        active_days,
        longest_streak: longest,
        best_month: peak(&monthly, &MONTHS),
        best_weekday: peak(&weekdays, &WEEKDAYS),
        best_day: best_day.map(|(i, c)| Peak {
            label: (start + chrono::Days::new(i as u64)).format("%b %-d").to_string(),
            count: c,
        }),
        levels: levels(&daily),
        monthly,
        weekdays,
        first_weekday: start.weekday().num_days_from_sunday() as u8,
        daily,
    }
}

/// GitHub-style quartile buckets over the non-zero days.
fn levels(daily: &[u32]) -> Vec<u8> {
    let mut nz: Vec<u32> = daily.iter().copied().filter(|&c| c > 0).collect();
    if nz.is_empty() {
        return vec![0; daily.len()];
    }
    nz.sort_unstable();
    let q = |p: f64| nz[((nz.len() - 1) as f64 * p).round() as usize];
    let (q1, q2, q3) = (q(0.25), q(0.5), q(0.75));
    daily
        .iter()
        .map(|&c| match c {
            0 => 0,
            c if c <= q1 => 1,
            c if c <= q2 => 2,
            c if c <= q3 => 3,
            _ => 4,
        })
        .collect()
}

pub fn power_level(s: &Solved, y: &YearStats, c: Option<&ContestSummary>) -> PowerLevel {
    let rating = c.map(|c| c.rating).unwrap_or(0.0);
    let hard_share = if s.total > 0 { s.hard as f64 / s.total as f64 } else { 0.0 };
    let (title, tagline) = if rating >= 2400.0 {
        ("Grandmaster", "Contest rating most people only dream about.")
    } else if rating >= 2000.0 {
        ("Contest Beast", "You show up on Saturday nights and win.")
    } else if hard_share >= 0.25 && s.total >= 100 {
        ("Hard Mode", "Easy problems are a rumour to you.")
    } else if y.longest_streak >= 100 {
        ("Unbreakable", "Triple-digit streak. Nothing stops you.")
    } else if s.total >= 1000 {
        ("Algorithm Monk", "A thousand problems deep.")
    } else if s.total >= 500 {
        ("Pattern Seeker", "You see the trick before reading the constraints.")
    } else if y.active_days >= 150 {
        ("Daily Grinder", "Consistency is your superpower.")
    } else if s.total >= 100 {
        ("Rising Coder", "Three digits solved and climbing.")
    } else {
        ("Warming Up", "Every grandmaster started with Two Sum.")
    };
    PowerLevel { title: title.into(), tagline: tagline.into() }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ts(y: i32, m: u32, d: u32) -> i64 {
        NaiveDate::from_ymd_opt(y, m, d).unwrap().and_hms_opt(0, 0, 0).unwrap().and_utc().timestamp()
    }

    #[test]
    fn streak_months_and_bounds() {
        let cal = format!(
            r#"{{"{}":2,"{}":3,"{}":1,"{}":9,"{}":50}}"#,
            ts(2026, 3, 1),
            ts(2026, 3, 2),
            ts(2026, 3, 3),
            ts(2026, 7, 10),
            ts(2025, 12, 31) // previous year: ignored
        );
        let y = year_stats(&cal, 2026);
        assert_eq!(y.daily.len(), 365);
        assert_eq!(y.submissions, 15);
        assert_eq!(y.active_days, 4);
        assert_eq!(y.longest_streak, 3);
        assert_eq!(y.best_month.unwrap().label, "July");
        assert_eq!(y.best_day.unwrap().label, "Jul 10");
        assert_eq!(y.first_weekday, 4); // Jan 1 2026 is a Thursday
    }

    #[test]
    fn leap_year_and_bad_json() {
        assert_eq!(year_stats("{}", 2028).daily.len(), 366);
        let y = year_stats("not json", 2026);
        assert_eq!(y.submissions, 0);
        assert!(y.best_month.is_none());
    }

    #[test]
    fn levels_are_bucketed() {
        let l = levels(&[0, 1, 2, 3, 4, 100]);
        assert_eq!(l[0], 0);
        assert_eq!(l[5], 4);
        assert!(l.iter().all(|&x| x <= 4));
    }
}
