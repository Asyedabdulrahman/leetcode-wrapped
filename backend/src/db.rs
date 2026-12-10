//! Persistence layer: SQLite (local file) or Postgres (e.g. Neon), chosen by `DATABASE_URL`.
//!
//! Keeps `moka` and `SiteStats` in memory as the fast read tier, while syncing
//! wrapped profiles and unique user counts to the database so data survives restarts.
//! Queries use `$1`-style placeholders and portable SQL so both engines run them.

use std::{path::Path, sync::Arc};

use chrono::{FixedOffset, TimeZone, Utc};
use sqlx::{
    any::{install_default_drivers, AnyPoolOptions},
    AnyPool, Row,
};

use crate::{
    compute::Wrapped,
    stats::{RecentUser, VisitEvent},
};

#[derive(Clone)]
pub struct Db {
    pool: AnyPool,
    postgres: bool,
}

impl Db {
    pub async fn connect(url: &str) -> Result<Self, sqlx::Error> {
        install_default_drivers();
        let postgres = url.starts_with("postgres://") || url.starts_with("postgresql://");
        if postgres {
            let pool = AnyPoolOptions::new()
                .max_connections(5)
                .min_connections(0)
                .acquire_timeout(std::time::Duration::from_secs(15))
                .idle_timeout(Some(std::time::Duration::from_secs(240)))
                .connect(url)
                .await?;
            let db = Self { pool, postgres };
            db.init_schema().await?;
            return Ok(db);
        }
        let path_str = url.strip_prefix("sqlite://").or_else(|| url.strip_prefix("sqlite:")).unwrap_or(url);
        if path_str != ":memory:" {
            if let Some(parent) = Path::new(path_str).parent().filter(|p| !p.as_os_str().is_empty()) {
                let _ = std::fs::create_dir_all(parent);
            }
        }
        // `mode=rwc` creates the file if it doesn't exist yet.
        let url = if url.contains(":memory:") || url.contains("mode=") {
            url.to_string()
        } else {
            format!("{url}{}mode=rwc", if url.contains('?') { '&' } else { '?' })
        };
        let pool = AnyPoolOptions::new()
            .max_connections(if url.contains(":memory:") { 1 } else { 5 })
            .connect(&url)
            .await?;
        let db = Self { pool, postgres: false };
        db.init_schema().await?;
        Ok(db)
    }

    async fn init_schema(&self) -> Result<(), sqlx::Error> {
        let id_col = if self.postgres { "id BIGSERIAL PRIMARY KEY" } else { "id INTEGER PRIMARY KEY AUTOINCREMENT" };
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS wrapped_profiles (
                username_lower TEXT NOT NULL,
                year INTEGER NOT NULL,
                data TEXT NOT NULL,
                generated_at BIGINT NOT NULL,
                PRIMARY KEY (username_lower, year)
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS wrapped_users (
                username_lower TEXT PRIMARY KEY,
                username TEXT NOT NULL,
                avatar TEXT,
                country TEXT,
                wrapped_at BIGINT NOT NULL
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        // Safe migration for existing databases created before the country column existed.
        let _ = sqlx::query(if self.postgres {
            "ALTER TABLE wrapped_users ADD COLUMN IF NOT EXISTS country TEXT"
        } else {
            "ALTER TABLE wrapped_users ADD COLUMN country TEXT"
        })
            .execute(&self.pool)
            .await;

        sqlx::query(&format!(
            "CREATE TABLE IF NOT EXISTS visit_events ( \
                {id_col}, ts BIGINT NOT NULL, country TEXT NOT NULL, source TEXT NOT NULL, \
                device TEXT NOT NULL, action TEXT NOT NULL )"
        ))
        .execute(&self.pool)
        .await?;

        sqlx::query(&format!(
            "CREATE TABLE IF NOT EXISTS ad_events ( \
                {id_col}, ts BIGINT NOT NULL, ad TEXT NOT NULL, kind TEXT NOT NULL, \
                country TEXT NOT NULL, device TEXT NOT NULL )"
        ))
        .execute(&self.pool)
        .await?;
        sqlx::query("CREATE INDEX IF NOT EXISTS ad_events_ad_ts ON ad_events (ad, ts)")
            .execute(&self.pool)
            .await?;
        sqlx::query("CREATE INDEX IF NOT EXISTS visit_events_ts ON visit_events (ts)")
            .execute(&self.pool)
            .await?;

        Ok(())
    }

    /// One sponsored-slide view or click.
    pub async fn record_ad_event(&self, ad: &str, kind: &str, country: &str, device: &str) {
        let res = sqlx::query("INSERT INTO ad_events (ts, ad, kind, country, device) VALUES ($1, $2, $3, $4, $5)")
            .bind(Utc::now().timestamp())
            .bind(ad)
            .bind(kind)
            .bind(country)
            .bind(device)
            .execute(&self.pool)
            .await;
        if let Err(e) = res {
            tracing::warn!(error = %e, ad, kind, "failed to record ad event");
        }
    }

    /// Views, clicks and click-through rate for one ad: all time, last 7 days, last
    /// 24 hours, plus clicks per day (last 14 days) and top countries / devices.
    pub async fn ad_report(&self, ad: &str) -> Result<serde_json::Value, sqlx::Error> {
        let now = Utc::now().timestamp();
        let mut windows = serde_json::Map::new();
        for (label, since) in [("allTime", 0), ("last7Days", now - 7 * 86_400), ("last24Hours", now - 86_400)] {
            let row = sqlx::query(
                "SELECT COALESCE(SUM(CASE WHEN kind = 'view' THEN 1 ELSE 0 END), 0) AS views, \
                        COALESCE(SUM(CASE WHEN kind = 'click' THEN 1 ELSE 0 END), 0) AS clicks \
                 FROM ad_events WHERE ad = $1 AND ts >= $2",
            )
            .bind(ad)
            .bind(since)
            .fetch_one(&self.pool)
            .await?;
            let views: i64 = row.try_get("views")?;
            let clicks: i64 = row.try_get("clicks")?;
            let ctr = if views > 0 { (clicks as f64 * 1000.0 / views as f64).round() / 10.0 } else { 0.0 };
            windows.insert(label.into(), serde_json::json!({ "views": views, "clicks": clicks, "ctrPercent": ctr }));
        }

        // Daily counts, bucketed by India date (done here so the SQL stays portable).
        let ist = FixedOffset::east_opt(5 * 3600 + 30 * 60).expect("valid offset");
        let mut by_day: std::collections::BTreeMap<String, (i64, i64)> = Default::default();
        for r in sqlx::query("SELECT ts, kind FROM ad_events WHERE ad = $1 AND ts >= $2")
            .bind(ad)
            .bind(now - 14 * 86_400)
            .fetch_all(&self.pool)
            .await?
        {
            let (Ok(ts), Ok(kind)) = (r.try_get::<i64, _>("ts"), r.try_get::<String, _>("kind")) else { continue };
            let Some(t) = ist.timestamp_opt(ts, 0).single() else { continue };
            let e = by_day.entry(t.format("%Y-%m-%d").to_string()).or_default();
            if kind == "view" { e.0 += 1 } else { e.1 += 1 }
        }
        let days = by_day
            .into_iter()
            .rev()
            .map(|(day, (views, clicks))| serde_json::json!({ "day": day, "views": views, "clicks": clicks }))
            .collect::<Vec<_>>();

        let mut breakdown = serde_json::Map::new();
        for col in ["country", "device"] {
            let rows = sqlx::query(&format!(
                "SELECT {col} AS k, COUNT(*) AS n FROM ad_events WHERE ad = $1 AND kind = 'click' \
                 GROUP BY {col} ORDER BY n DESC LIMIT 10"
            ))
            .bind(ad)
            .fetch_all(&self.pool)
            .await?;
            let m: serde_json::Map<String, serde_json::Value> = rows
                .into_iter()
                .filter_map(|r| Some((r.try_get::<String, _>("k").ok()?, r.try_get::<i64, _>("n").ok()?.into())))
                .collect();
            breakdown.insert(format!("clicksBy{}", if col == "country" { "Country" } else { "Device" }), m.into());
        }

        Ok(serde_json::json!({ "ad": ad, "totals": windows, "daily": days, "breakdown": breakdown, "timezone": "IST" }))
    }

    /// Load profiles still within `STALE_TTL` into the in-memory store on startup.
    pub async fn load_profiles(&self, min_generated_at: i64) -> Vec<Wrapped> {
        let rows = match sqlx::query("SELECT data FROM wrapped_profiles WHERE generated_at >= $1")
            .bind(min_generated_at)
            .fetch_all(&self.pool)
            .await
        {
            Ok(r) => r,
            Err(e) => {
                tracing::warn!(error = %e, "could not load profiles from database");
                return Vec::new();
            }
        };

        let mut out = Vec::with_capacity(rows.len());
        for row in rows {
            if let Ok(json_str) = row.try_get::<String, _>("data") {
                if let Ok(w) = serde_json::from_str::<Wrapped>(&json_str) {
                    out.push(w);
                }
            }
        }
        out
    }

    /// Load wrapped usernames and the 24 most recent users on startup.
    pub async fn load_stats(&self) -> (Vec<String>, Vec<RecentUser>) {
        let wrapped = sqlx::query_scalar::<_, String>("SELECT username_lower FROM wrapped_users")
            .fetch_all(&self.pool)
            .await
            .unwrap_or_else(|e| {
                tracing::warn!(error = %e, "could not load wrapped users from database");
                Vec::new()
            });

        let recent_rows = sqlx::query(
            "SELECT username, avatar, country, wrapped_at FROM wrapped_users ORDER BY wrapped_at DESC LIMIT 100",
        )
        .fetch_all(&self.pool)
        .await
        .unwrap_or_default();

        let recent = recent_rows
            .into_iter()
            .filter_map(|row| {
                Some(RecentUser {
                    username: row.try_get("username").ok()?,
                    avatar: row.try_get("avatar").ok().flatten(),
                    country: row.try_get("country").ok().flatten(),
                    wrapped_at: row.try_get("wrapped_at").unwrap_or(0),
                })
            })
            .collect();

        (wrapped, recent)
    }

    pub async fn upsert_profile(&self, w: Arc<Wrapped>) {
        let Ok(data) = serde_json::to_string(&*w) else { return };
        let res = sqlx::query(
            r#"
            INSERT INTO wrapped_profiles (username_lower, year, data, generated_at)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (username_lower, year)
            DO UPDATE SET data = excluded.data, generated_at = excluded.generated_at
            "#,
        )
        .bind(w.username.to_lowercase())
        .bind(w.year)
        .bind(data)
        .bind(w.generated_at)
        .execute(&self.pool)
        .await;

        if let Err(e) = res {
            tracing::warn!(error = %e, username = %w.username, "failed to upsert profile to database");
        }
    }

    pub async fn record_wrap(&self, username: &str, avatar: Option<&str>, country: Option<&str>) {
        let now = Utc::now().timestamp();
        let res = sqlx::query(
            r#"
            INSERT INTO wrapped_users (username_lower, username, avatar, country, wrapped_at)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (username_lower)
            DO UPDATE SET username = excluded.username, avatar = excluded.avatar, country = COALESCE(excluded.country, wrapped_users.country), wrapped_at = excluded.wrapped_at
            "#,
        )
        .bind(username.to_lowercase())
        .bind(username)
        .bind(avatar)
        .bind(country)
        .bind(now)
        .execute(&self.pool)
        .await;

        if let Err(e) = res {
            tracing::warn!(error = %e, username, "failed to record wrap in database");
        }
    }

    pub async fn load_events(&self, min_ts: i64) -> Vec<VisitEvent> {
        let rows = match sqlx::query(
            "SELECT ts, country, source, device, action FROM visit_events WHERE ts >= $1 ORDER BY ts DESC LIMIT 5000",
        )
        .bind(min_ts)
        .fetch_all(&self.pool)
        .await
        {
            Ok(r) => r,
            Err(e) => {
                tracing::warn!(error = %e, "could not load visit events from database");
                return Vec::new();
            }
        };

        rows.into_iter()
            .filter_map(|row| {
                Some(VisitEvent {
                    ts: row.try_get("ts").ok()?,
                    country: row.try_get("country").ok()?,
                    source: row.try_get("source").ok()?,
                    device: row.try_get("device").ok()?,
                    action: row.try_get("action").ok()?,
                })
            })
            .collect()
    }

    pub async fn record_event(&self, ev: VisitEvent) {
        let res = sqlx::query(
            "INSERT INTO visit_events (ts, country, source, device, action) VALUES ($1, $2, $3, $4, $5)",
        )
        .bind(ev.ts)
        .bind(ev.country)
        .bind(ev.source)
        .bind(ev.device)
        .bind(ev.action)
        .execute(&self.pool)
        .await;

        if let Err(e) = res {
            tracing::warn!(error = %e, "failed to record visit event in database");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{compute, mock};

    #[tokio::test]
    async fn sqlite_roundtrip_persists_profiles_and_stats() {
        let db = Db::connect("sqlite::memory:").await.unwrap();
        let w = Arc::new(compute::build(mock::profile("alice", 2026), 2026));
        db.upsert_profile(w.clone()).await;
        db.record_wrap("Alice", None, Some("IN")).await;

        let profiles = db.load_profiles(w.generated_at - 10).await;
        assert_eq!(profiles.len(), 1);
        assert_eq!(profiles[0].username, "alice");

        let (wrapped, recent) = db.load_stats().await;
        assert_eq!(wrapped, vec!["alice"]);

        db.record_ad_event("vanakkam-dsa", "view", "IN", "Phone").await;
        db.record_ad_event("vanakkam-dsa", "view", "IN", "Desktop").await;
        db.record_ad_event("vanakkam-dsa", "click", "IN", "Phone").await;
        let r = db.ad_report("vanakkam-dsa").await.unwrap();
        assert_eq!(r["totals"]["allTime"]["views"], 2);
        assert_eq!(r["totals"]["allTime"]["clicks"], 1);
        assert_eq!(r["totals"]["allTime"]["ctrPercent"], 50.0);
        assert_eq!(r["breakdown"]["clicksByCountry"]["IN"], 1);
        assert_eq!(recent.len(), 1);
        assert_eq!(recent[0].username, "Alice");
        assert_eq!(recent[0].country.as_deref(), Some("IN"));
    }
}
