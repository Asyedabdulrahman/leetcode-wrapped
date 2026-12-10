mod compute;
mod config;
mod db;
mod error;
mod leetcode;
mod mock;
mod proxy;
mod stats;
mod store;

use std::{
    net::{IpAddr, SocketAddr},
    sync::Arc,
    time::Duration,
};

use axum::{
    extract::{ConnectInfo, Path, Query, State},
    http::{header, HeaderMap, HeaderValue, Method},
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use chrono::{Datelike, Utc};
use moka::future::Cache;
use serde::Deserialize;
use serde_json::json;
use tower_http::{compression::CompressionLayer, cors::CorsLayer, trace::TraceLayer};

use compute::Wrapped;
use config::Config;
use error::{AppError, FetchError};
use leetcode::LeetCodeClient;
use stats::SiteStats;
use store::{Key, Store};

#[derive(Clone)]
struct AppState {
    cfg: Arc<Config>,
    client: LeetCodeClient,
    store: Arc<Store>,
    not_found: Cache<Key, ()>,
    /// "ip|ad|kind" seen recently, so reloads and repeat taps count once per 30 min.
    ad_seen: Cache<String, ()>,
    stats: Arc<SiteStats>,
    db: Option<db::Db>,
}

#[derive(Deserialize)]
struct YearQuery {
    year: Option<i32>,
}

#[derive(Deserialize)]
struct StatsQuery {
    src: Option<String>,
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "lc_wrapped_api=info,tower_http=warn".into()),
        )
        .init();

    let cfg = Arc::new(Config::from_env());
    let db = match cfg.database_url.as_deref() {
        Some(url) => match db::Db::connect(url).await {
            Ok(db) => {
                tracing::info!(postgres = url.starts_with("postgres"), "connected to database");
                Some(db)
            }
            Err(e) => {
                tracing::error!(error = %e, "database connection failed; continuing without db");
                None
            }
        },
        None => None,
    };

    let state = AppState {
        client: LeetCodeClient::new(&cfg),
        store: Arc::new(Store::new(cfg.cache_ttl, cfg.stale_ttl, cfg.cache_capacity, cfg.cache_file.clone())),
        not_found: Cache::builder().max_capacity(10_000).time_to_live(cfg.not_found_ttl).build(),
        ad_seen: Cache::builder().max_capacity(100_000).time_to_live(Duration::from_secs(30 * 60)).build(),
        stats: Arc::new(SiteStats::load(cfg.stats_file.clone(), cfg.rate_limit_per_min)),
        db: db.clone(),
        cfg: cfg.clone(),
    };

    state.store.load().await;
    if let Some(db) = &db {
        let min_ts = Utc::now().timestamp() - cfg.stale_ttl.as_secs() as i64;
        let profiles = db.load_profiles(min_ts).await;
        let loaded = state.store.insert_many(profiles).await;
        let (wrapped, recent) = db.load_stats().await;
        let total = wrapped.len();
        state.stats.hydrate(wrapped, recent);
        let events = db.load_events(Utc::now().timestamp() - 30 * 86_400).await;
        let ev_count = events.len();
        state.stats.hydrate_events(events);
        tracing::info!(profiles = loaded, users = total, events = ev_count, "restored state from database");
    }

    // Background housekeeping: prune counters every 30s, save them every 60s,
    // save the profile cache every 5 minutes.
    {
        let stats = state.stats.clone();
        let store = state.store.clone();
        tokio::spawn(async move {
            let mut tick = tokio::time::interval(Duration::from_secs(30));
            let mut n = 0u64;
            loop {
                tick.tick().await;
                stats.prune();
                n += 1;
                if n % 2 == 0 {
                    stats.save().await;
                }
                if n % 10 == 0 {
                    store.save().await;
                }
            }
        });
    }

    let origins: Vec<HeaderValue> = cfg.allowed_origins.iter().filter_map(|o| o.parse().ok()).collect();
    let cors = CorsLayer::new()
        .allow_origin(origins)
        .allow_methods([Method::GET])
        .max_age(Duration::from_secs(3600));

    let app = Router::new()
        .route("/api/health", get(health))
        .route("/api/stats", get(site_stats))
        .route("/api/wrapped/{username}", get(wrapped))
        .route("/api/compare/{a}/{b}", get(compare))
        .route("/api/ad/{ad}/report", get(ad_report))
        .route("/api/ad/{ad}/{kind}", get(ad_event))
        .layer(CompressionLayer::new())
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state.clone());

    let addr = SocketAddr::from(([0, 0, 0, 0], cfg.port));
    let listener = tokio::net::TcpListener::bind(addr).await.expect("bind port");
    tracing::info!(%addr, mock = cfg.mock, "listening");

    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>())
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("server");

    state.stats.save().await;
    state.store.save().await;
    tracing::info!("stopped");
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let term = async {
        if let Ok(mut s) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            s.recv().await;
        }
    };
    #[cfg(not(unix))]
    let term = std::future::pending::<()>();
    tokio::select! { _ = ctrl_c => {}, _ = term => {} }
}

// ---------- helpers ----------

fn is_trusted_proxy_peer(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4.is_loopback() || v4.is_private() || v4.is_link_local(),
        IpAddr::V6(v6) => v6.is_loopback() || (v6.segments()[0] & 0xfe00) == 0xfc00,
    }
}

/// The visitor's IP, for rate limiting and the "unwrapping now" count.
/// Behind a trusted proxy (TRUST_PROXY=1 and a loopback/private TCP peer) we read
/// REAL_IP_HEADER (e.g. cf-connecting-ip behind Cloudflare), otherwise the last
/// X-Forwarded-For entry appended by our own proxy. Public TCP peers cannot spoof headers.
fn client_ip(cfg: &Config, headers: &HeaderMap, peer: SocketAddr) -> IpAddr {
    if cfg.trust_proxy && is_trusted_proxy_peer(peer.ip()) {
        let from_header = |name: &str, last: bool| -> Option<IpAddr> {
            let v = headers.get(name)?.to_str().ok()?;
            let part = if last { v.rsplit(',').next() } else { v.split(',').next() }?;
            part.trim().parse().ok()
        };
        if let Some(ip) = cfg.real_ip_header.as_deref().and_then(|h| from_header(h, false)) {
            return ip;
        }
        if let Some(ip) = from_header("x-forwarded-for", true) {
            return ip;
        }
    }
    peer.ip()
}

fn validate_username(u: &str) -> Result<String, AppError> {
    let u = u.trim().trim_start_matches('@');
    let ok = !u.is_empty()
        && u.len() <= 40
        && u.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'));
    if ok {
        Ok(u.to_string())
    } else {
        Err(AppError::BadRequest("That doesn't look like a LeetCode username.".into()))
    }
}

fn validate_year(y: Option<i32>) -> Result<i32, AppError> {
    let now = Utc::now().year();
    let y = y.unwrap_or(now);
    if (2015..=now).contains(&y) {
        Ok(y)
    } else {
        Err(AppError::BadRequest(format!("Year must be between 2015 and {now}.")))
    }
}

/// Cached, de-duplicated fetch: many concurrent requests for the same user
/// share one upstream call (moka's try_get_with). If LeetCode fails or has paused
/// us, fall back to the last-known profile (up to STALE_TTL old) instead of an error.
async fn get_wrapped(state: &AppState, username: &str, year: i32, country: Option<String>) -> Result<Arc<Wrapped>, FetchError> {
    let key: Key = store::key(username, year);
    if state.not_found.contains_key(&key) {
        return Err(FetchError::NotFound);
    }
    let res = state
        .store
        .fresh
        .try_get_with(key.clone(), async {
            let raw = if state.cfg.mock {
                if username.to_lowercase().starts_with("missing") {
                    return Err(FetchError::NotFound);
                }
                mock::profile(username, year)
            } else {
                state.client.fetch(username, year).await?
            };
            let w = Arc::new(compute::build(raw, year));
            state.store.remember(w.clone()).await;
            if let Some(db) = state.db.clone() {
                let w_db = w.clone();
                tokio::spawn(async move {
                    db.upsert_profile(w_db).await;
                });
            }
            Ok(w)
        })
        .await;
    match res {
        Ok(w) => {
            state.stats.record_wrap(&w.username, w.avatar.clone(), country.clone());
            if let Some(db) = state.db.clone() {
                let username = w.username.clone();
                let avatar = w.avatar.clone();
                tokio::spawn(async move {
                    db.record_wrap(&username, avatar.as_deref(), country.as_deref()).await;
                });
            }
            Ok(w)
        }
        Err(e) => {
            let e = (*e).clone();
            if matches!(e, FetchError::NotFound) {
                state.not_found.insert(key, ()).await;
                return Err(e);
            }
            if let Some(w) = state.store.stale.get(&key).await {
                tracing::info!(username, error = %e, "LeetCode unavailable; serving last-known profile");
                return Ok(w);
            }
            Err(e)
        }
    }
}

fn cacheable(body: impl IntoResponse) -> impl IntoResponse {
    ([(header::CACHE_CONTROL, "public, max-age=600, s-maxage=3600")], body)
}

// ---------- handlers ----------

async fn health(State(s): State<AppState>) -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "mock": s.cfg.mock,
        "upstream": s.client.pool.status(),
        "cache": { "fresh": s.store.fresh.entry_count(), "known": s.store.stale.entry_count() },
    }))
}

fn extract_meta(headers: &HeaderMap, src_param: Option<&str>) -> (String, String, String) {
    let country = headers
        .get("cf-ipcountry")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_ascii_uppercase())
        .filter(|s| s.len() == 2 && s != "XX" && s != "T1")
        .unwrap_or_else(|| "Unknown".to_string());

    let ua = headers
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    let device = if ua.contains("mobile") || ua.contains("android") || ua.contains("iphone") || ua.contains("ipad") {
        "Phone"
    } else {
        "Desktop"
    };

    let raw_ref = src_param
        .filter(|s| !s.trim().is_empty())
        .or_else(|| headers.get(header::REFERER).and_then(|v| v.to_str().ok()))
        .unwrap_or("")
        .to_ascii_lowercase();
    let source = if raw_ref.is_empty() || raw_ref.contains("leetwrapped.in") || raw_ref.contains("localhost") {
        "Direct"
    } else if raw_ref.contains("google.") {
        "Google"
    } else if raw_ref.contains("twitter.com") || raw_ref.contains("x.com") || raw_ref.contains("t.co") {
        "X"
    } else if raw_ref.contains("linkedin.com") || raw_ref.contains("lnkd.in") {
        "LinkedIn"
    } else if raw_ref.contains("whatsapp") || raw_ref.contains("wa.me") {
        "WhatsApp"
    } else if raw_ref.contains("github.com") {
        "GitHub"
    } else if raw_ref.contains("bing.com") {
        "Bing"
    } else {
        "Other"
    };

    (country, source.to_string(), device.to_string())
}

fn record_visit(state: &AppState, ip: IpAddr, headers: &HeaderMap, src: Option<&str>, action: Option<&str>) {
    let (country, source, device) = extract_meta(headers, src);
    let session_ev = state.stats.touch_meta(ip, &country, &source, &device);
    let action_ev = action.map(|a| state.stats.record_activity(&country, &source, &device, a));
    if let Some(db) = state.db.clone() {
        if session_ev.is_some() || action_ev.is_some() {
            tokio::spawn(async move {
                if let Some(ev) = session_ev {
                    db.record_event(ev).await;
                }
                if let Some(ev) = action_ev {
                    db.record_event(ev).await;
                }
            });
        }
    }
}

async fn ensure_fetch_budget(state: &AppState, ip: IpAddr, targets: &[(&str, i32)]) -> Result<(), AppError> {
    state.stats.allow_api(ip, targets.len() as u32).map_err(AppError::RateLimited)?;
    for &(username, year) in targets {
        let key = store::key(username, year);
        if !state.store.fresh.contains_key(&key) && !state.not_found.contains_key(&key) {
            state.stats.allow_miss(ip).map_err(AppError::RateLimited)?;
        }
    }
    Ok(())
}

async fn site_stats(
    State(s): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Query(q): Query<StatsQuery>,
) -> Result<impl IntoResponse, AppError> {
    let ip = client_ip(&s.cfg, &headers, peer);
    s.stats.allow_read(ip).map_err(AppError::RateLimited)?;
    record_visit(&s, ip, &headers, q.src.as_deref(), None);
    let (active, total, recent) = s.stats.snapshot();
    let telemetry = s.stats.telemetry();
    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({ "activeNow": active, "totalWrapped": total, "recent": recent, "telemetry": telemetry })),
    ))
}

/// Sponsor ids are short slugs like "vanakkam-dsa".
fn valid_ad(ad: &str) -> bool {
    !ad.is_empty() && ad.len() <= 40 && ad.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// Counts a sponsored-slide `view` or `click` (once per visitor per 30 minutes).
async fn ad_event(
    State(s): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Path((ad, kind)): Path<(String, String)>,
) -> Result<impl IntoResponse, AppError> {
    if !valid_ad(&ad) || !matches!(kind.as_str(), "view" | "click") {
        return Err(AppError::BadRequest("unknown ad event".into()));
    }
    let ip = client_ip(&s.cfg, &headers, peer);
    s.stats.allow_read(ip).map_err(AppError::RateLimited)?;
    let key = format!("{ip}|{ad}|{kind}");
    if !s.ad_seen.contains_key(&key) {
        s.ad_seen.insert(key, ()).await;
        if let Some(db) = s.db.clone() {
            let (country, _, device) = extract_meta(&headers, None);
            tokio::spawn(async move { db.record_ad_event(&ad, &kind, &country, &device).await });
        }
    }
    Ok(([(header::CACHE_CONTROL, "no-store")], Json(json!({ "ok": true }))))
}

/// Private report: GET /api/ad/{ad}/report?key=<ADMIN_KEY>. A plain 404 without a valid key.
async fn ad_report(
    State(s): State<AppState>,
    Path(ad): Path<String>,
    Query(q): Query<ReportQuery>,
) -> axum::response::Response {
    let not_found = || (axum::http::StatusCode::NOT_FOUND, "not found").into_response();
    let ok = match (&s.cfg.admin_key, &q.key) {
        (Some(want), Some(got)) => want.len() == got.len() && want.bytes().zip(got.bytes()).fold(0u8, |a, (x, y)| a | (x ^ y)) == 0,
        _ => false,
    };
    if !ok || !valid_ad(&ad) {
        return not_found();
    }
    let Some(db) = s.db.clone() else { return not_found() };
    match db.ad_report(&ad).await {
        Ok(report) => ([(header::CACHE_CONTROL, "no-store")], Json(report)).into_response(),
        Err(e) => {
            tracing::warn!(error = %e, "ad report failed");
            not_found()
        }
    }
}

#[derive(Deserialize)]
struct ReportQuery {
    key: Option<String>,
}

async fn wrapped(
    State(s): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Path(username): Path<String>,
    Query(q): Query<YearQuery>,
) -> Result<impl IntoResponse, AppError> {
    let ip = client_ip(&s.cfg, &headers, peer);
    let username = validate_username(&username)?;
    let year = validate_year(q.year)?;
    ensure_fetch_budget(&s, ip, &[(&username, year)]).await?;
    let (country, _, _) = extract_meta(&headers, None);
    let country_opt = if country != "Unknown" { Some(country) } else { None };
    let w = get_wrapped(&s, &username, year, country_opt).await?;
    record_visit(&s, ip, &headers, None, Some("unwrapped"));
    Ok(cacheable(Json(w)))
}

async fn compare(
    State(s): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Path((a, b)): Path<(String, String)>,
    Query(q): Query<YearQuery>,
) -> Result<impl IntoResponse, AppError> {
    let ip = client_ip(&s.cfg, &headers, peer);
    let (a, b) = (validate_username(&a)?, validate_username(&b)?);
    let year = validate_year(q.year)?;
    ensure_fetch_budget(&s, ip, &[(&a, year), (&b, year)]).await?;
    let (country, _, _) = extract_meta(&headers, None);
    let country_opt = if country != "Unknown" { Some(country) } else { None };
    let (wa, wb) = tokio::join!(get_wrapped(&s, &a, year, country_opt.clone()), get_wrapped(&s, &b, year, country_opt));
    let (ra, rb) = (wa?, wb?);
    record_visit(&s, ip, &headers, None, Some("compared"));
    Ok(cacheable(Json(json!({ "a": ra, "b": rb }))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn usernames() {
        assert_eq!(validate_username("@lee_215").unwrap(), "lee_215");
        assert!(validate_username("").is_err());
        assert!(validate_username("a b").is_err());
        assert!(validate_username("x/../y").is_err());
        assert!(validate_username(&"a".repeat(41)).is_err());
    }

    #[test]
    fn client_ip_behind_proxy() {
        let peer: SocketAddr = "10.0.0.2:5000".parse().unwrap();
        let mut h = HeaderMap::new();
        h.insert("x-forwarded-for", "6.6.6.6, 1.2.3.4".parse().unwrap());
        h.insert("cf-connecting-ip", "9.9.9.9".parse().unwrap());
        let mut cfg = Config::from_env();

        cfg.trust_proxy = false; // direct: never trust headers
        cfg.real_ip_header = None;
        assert_eq!(client_ip(&cfg, &h, peer).to_string(), "10.0.0.2");

        cfg.trust_proxy = true; // behind Caddy: last X-Forwarded-For hop, not the spoofable first
        assert_eq!(client_ip(&cfg, &h, peer).to_string(), "1.2.3.4");

        cfg.real_ip_header = Some("cf-connecting-ip".into()); // behind Cloudflare
        assert_eq!(client_ip(&cfg, &h, peer).to_string(), "9.9.9.9");

        // Untrusted public TCP peer must not spoof proxy headers even when TRUST_PROXY=1
        let public_peer: SocketAddr = "8.8.8.8:5000".parse().unwrap();
        assert_eq!(client_ip(&cfg, &h, public_peer).to_string(), "8.8.8.8");
    }

    #[test]
    fn years() {
        assert!(validate_year(Some(2014)).is_err());
        assert!(validate_year(Some(Utc::now().year() + 1)).is_err());
        assert_eq!(validate_year(None).unwrap(), Utc::now().year());
    }
}
