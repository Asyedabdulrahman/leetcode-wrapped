//! SQLite persistence layer.
//!
//! Keeps `moka` and `SiteStats` in memory as the fast read tier, while syncing
//! wrapped profiles and unique user counts to SQLite so data survives restarts.

use std::{path::Path, str::FromStr, sync::Arc};

use chrono::Utc;
use sqlx::{
    sqlite::{SqliteConnectOptions, SqlitePoolOptions},
    Row, SqlitePool,
};

use crate::{
    compute::Wrapped,
    stats::{RecentUser, VisitEvent},
};

#[derive(Clone)]
pub struct Db {
    pool: SqlitePool,
}

impl Db {
    pub async fn connect(url: &str) -> Result<Self, sqlx::Error> {
        let path_str = url.strip_prefix("sqlite://").or_else(|| url.strip_prefix("sqlite:")).unwrap_or(url);
        if path_str != ":memory:" {
            if let Some(parent) = Path::new(path_str).parent().filter(|p| !p.as_os_str().is_empty()) {
                let _ = std::fs::create_dir_all(parent);
            }
        }
        let opts = SqliteConnectOptions::from_str(url)?.create_if_missing(true);
        let pool = SqlitePoolOptions::new().max_connections(5).connect_with(opts).await?;
        let db = Self { pool };
        db.init_schema().await?;
        Ok(db)
    }

    async fn init_schema(&self) -> Result<(), sqlx::Error> {
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS wrapped_profiles (
                username_lower TEXT NOT NULL,
                year INTEGER NOT NULL,
                data TEXT NOT NULL,
                generated_at INTEGER NOT NULL,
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
                wrapped_at INTEGER NOT NULL
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        // Safe migration for existing databases created before the country column existed.
        let _ = sqlx::query("ALTER TABLE wrapped_users ADD COLUMN country TEXT")
            .execute(&self.pool)
            .await;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS visit_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ts INTEGER NOT NULL,
                country TEXT NOT NULL,
                source TEXT NOT NULL,
                device TEXT NOT NULL,
                action TEXT NOT NULL
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    /// Load profiles still within `STALE_TTL` into the in-memory store on startup.
    pub async fn load_profiles(&self, min_generated_at: i64) -> Vec<Wrapped> {
        let rows = match sqlx::query("SELECT data FROM wrapped_profiles WHERE generated_at >= ?")
            .bind(min_generated_at)
            .fetch_all(&self.pool)
            .await
        {
            Ok(r) => r,
            Err(e) => {
                tracing::warn!(error = %e, "could not load profiles from sqlite");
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
                tracing::warn!(error = %e, "could not load wrapped users from sqlite");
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
            VALUES (?, ?, ?, ?)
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
            tracing::warn!(error = %e, username = %w.username, "failed to upsert profile to sqlite");
        }
    }

    pub async fn record_wrap(&self, username: &str, avatar: Option<&str>, country: Option<&str>) {
        let now = Utc::now().timestamp();
        let res = sqlx::query(
            r#"
            INSERT INTO wrapped_users (username_lower, username, avatar, country, wrapped_at)
            VALUES (?, ?, ?, ?, ?)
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
            tracing::warn!(error = %e, username, "failed to record wrap in sqlite");
        }
    }

    pub async fn load_events(&self, min_ts: i64) -> Vec<VisitEvent> {
        let rows = match sqlx::query(
            "SELECT ts, country, source, device, action FROM visit_events WHERE ts >= ? ORDER BY ts DESC LIMIT 5000",
        )
        .bind(min_ts)
        .fetch_all(&self.pool)
        .await
        {
            Ok(r) => r,
            Err(e) => {
                tracing::warn!(error = %e, "could not load visit events from sqlite");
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
            "INSERT INTO visit_events (ts, country, source, device, action) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(ev.ts)
        .bind(ev.country)
        .bind(ev.source)
        .bind(ev.device)
        .bind(ev.action)
        .execute(&self.pool)
        .await;

        if let Err(e) = res {
            tracing::warn!(error = %e, "failed to record visit event in sqlite");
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
        assert_eq!(recent.len(), 1);
        assert_eq!(recent[0].username, "Alice");
        assert_eq!(recent[0].country.as_deref(), Some("IN"));
    }
}
