//! One-off copy of every row from one database to another, e.g. the local SQLite
//! file into Neon Postgres:
//!
//!   cargo run --release --bin copy_db -- sqlite:data/leetwrapped.db "postgres://...neon.tech/neondb?sslmode=require"
//!
//! The target's tables are created by starting the API against it once (or by this
//! tool, which creates them the same way). Rows already in the target are kept:
//! profiles and users are upserted, events are only copied when the target has none.

use sqlx::{any::install_default_drivers, AnyPool, Row};

const SCHEMA_PG: &[&str] = &[
    "CREATE TABLE IF NOT EXISTS wrapped_profiles (username_lower TEXT NOT NULL, year INTEGER NOT NULL, data TEXT NOT NULL, generated_at BIGINT NOT NULL, PRIMARY KEY (username_lower, year))",
    "CREATE TABLE IF NOT EXISTS wrapped_users (username_lower TEXT PRIMARY KEY, username TEXT NOT NULL, avatar TEXT, country TEXT, wrapped_at BIGINT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS visit_events (id BIGSERIAL PRIMARY KEY, ts BIGINT NOT NULL, country TEXT NOT NULL, source TEXT NOT NULL, device TEXT NOT NULL, action TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS ad_events (id BIGSERIAL PRIMARY KEY, ts BIGINT NOT NULL, ad TEXT NOT NULL, kind TEXT NOT NULL, country TEXT NOT NULL, device TEXT NOT NULL)",
];

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();
    let [_, from, to] = args.as_slice() else {
        eprintln!("usage: copy_db <from DATABASE_URL> <to DATABASE_URL>");
        std::process::exit(2);
    };
    install_default_drivers();
    let src = AnyPool::connect(from).await?;
    let dst = AnyPool::connect(to).await?;
    if to.starts_with("postgres") {
        for q in SCHEMA_PG {
            sqlx::query(q).execute(&dst).await?;
        }
    }

    // Profiles
    let rows = sqlx::query("SELECT username_lower, year, data, generated_at FROM wrapped_profiles").fetch_all(&src).await?;
    let mut tx = dst.begin().await?;
    for r in &rows {
        sqlx::query(
            "INSERT INTO wrapped_profiles (username_lower, year, data, generated_at) VALUES ($1, $2, $3, $4) \
             ON CONFLICT (username_lower, year) DO UPDATE SET data = excluded.data, generated_at = excluded.generated_at",
        )
        .bind(r.try_get::<String, _>("username_lower")?)
        .bind(r.try_get::<i64, _>("year")? as i32)
        .bind(r.try_get::<String, _>("data")?)
        .bind(r.try_get::<i64, _>("generated_at")?)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    println!("wrapped_profiles: {}", rows.len());

    // Users
    let rows = sqlx::query("SELECT username_lower, username, avatar, country, wrapped_at FROM wrapped_users").fetch_all(&src).await?;
    let mut tx = dst.begin().await?;
    for r in &rows {
        sqlx::query(
            "INSERT INTO wrapped_users (username_lower, username, avatar, country, wrapped_at) VALUES ($1, $2, $3, $4, $5) \
             ON CONFLICT (username_lower) DO UPDATE SET username = excluded.username, avatar = excluded.avatar, \
             country = COALESCE(excluded.country, wrapped_users.country), wrapped_at = excluded.wrapped_at",
        )
        .bind(r.try_get::<String, _>("username_lower")?)
        .bind(r.try_get::<String, _>("username")?)
        .bind(r.try_get::<Option<String>, _>("avatar")?)
        .bind(r.try_get::<Option<String>, _>("country")?)
        .bind(r.try_get::<i64, _>("wrapped_at")?)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    println!("wrapped_users: {}", rows.len());

    // Events (append-only): copy only into an empty target table so a re-run can't duplicate them.
    for (table, cols) in [
        ("visit_events", ["ts", "country", "source", "device", "action"]),
        ("ad_events", ["ts", "ad", "kind", "country", "device"]),
    ] {
        let existing: i64 = match sqlx::query(&format!("SELECT COUNT(*) AS n FROM {table}")).fetch_one(&dst).await {
            Ok(r) => r.try_get("n")?,
            Err(_) => 0,
        };
        if existing > 0 {
            println!("{table}: target already has {existing} rows, skipped");
            continue;
        }
        let rows = match sqlx::query(&format!("SELECT {} FROM {table}", cols.join(", "))).fetch_all(&src).await {
            Ok(r) => r,
            Err(_) => {
                println!("{table}: not in source, skipped");
                continue;
            }
        };
        let insert = format!("INSERT INTO {table} ({}) VALUES ($1, $2, $3, $4, $5)", cols.join(", "));
        let mut tx = dst.begin().await?;
        for r in &rows {
            sqlx::query(&insert)
                .bind(r.try_get::<i64, _>(cols[0])?)
                .bind(r.try_get::<String, _>(cols[1])?)
                .bind(r.try_get::<String, _>(cols[2])?)
                .bind(r.try_get::<String, _>(cols[3])?)
                .bind(r.try_get::<String, _>(cols[4])?)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        println!("{table}: {}", rows.len());
    }
    println!("done");
    Ok(())
}
