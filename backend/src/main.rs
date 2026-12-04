mod compute;
mod config;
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
    stats: Arc<SiteStats>,
}

#[derive(Deserialize)]
struct YearQuery {
    year: Option<i32>,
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
    let state = AppState {
        client: LeetCodeClient::new(&cfg),
        store: Arc::new(Store::new(cfg.cache_ttl, cfg.stale_ttl, cfg.cache_capacity, cfg.cache_file.clone())),
        not_found: Cache::builder().max_capacity(10_000).time_to_live(cfg.not_found_ttl).build(),
        stats: Arc::new(SiteStats::load(cfg.stats_file.clone(), cfg.rate_limit_per_min)),
        cfg: cfg.clone(),
    };

    state.store.load().await;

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

/// The visitor's IP, for rate limiting and the "unwrapping now" count.
/// Behind a proxy (TRUST_PROXY=1) the TCP peer is the proxy, so read the header it sets:
/// REAL_IP_HEADER if configured (e.g. cf-connecting-ip behind Cloudflare), otherwise the
/// last X-Forwarded-For entry, which is the one our own proxy (Caddy) appended.
fn client_ip(cfg: &Config, headers: &HeaderMap, peer: SocketAddr) -> IpAddr {
    if cfg.trust_proxy {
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
async fn get_wrapped(state: &AppState, username: &str, year: i32) -> Result<Arc<Wrapped>, FetchError> {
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
            Ok(w)
        })
        .await;
    match res {
        Ok(w) => {
            state.stats.record_wrap(&w.username, w.avatar.clone());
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

async fn site_stats(
    State(s): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> impl IntoResponse {
    s.stats.touch(client_ip(&s.cfg, &headers, peer));
    let (active, total, recent) = s.stats.snapshot();
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({ "activeNow": active, "totalWrapped": total, "recent": recent })),
    )
}

async fn wrapped(
    State(s): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Path(username): Path<String>,
    Query(q): Query<YearQuery>,
) -> Result<impl IntoResponse, AppError> {
    let ip = client_ip(&s.cfg, &headers, peer);
    s.stats.touch(ip);
    if !s.stats.allow(ip) {
        return Err(AppError::RateLimited);
    }
    let username = validate_username(&username)?;
    let year = validate_year(q.year)?;
    let w = get_wrapped(&s, &username, year).await?;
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
    s.stats.touch(ip);
    if !s.stats.allow(ip) {
        return Err(AppError::RateLimited);
    }
    let (a, b) = (validate_username(&a)?, validate_username(&b)?);
    let year = validate_year(q.year)?;
    let (wa, wb) = tokio::join!(get_wrapped(&s, &a, year), get_wrapped(&s, &b, year));
    Ok(cacheable(Json(json!({ "a": wa?, "b": wb? }))))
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
    }

    #[test]
    fn years() {
        assert!(validate_year(Some(2014)).is_err());
        assert!(validate_year(Some(Utc::now().year() + 1)).is_err());
        assert_eq!(validate_year(None).unwrap(), Utc::now().year());
    }
}
