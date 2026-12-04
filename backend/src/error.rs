use axum::{
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;

/// Errors from fetching a profile. Clone so the cache can share it between waiters.
#[derive(Debug, Clone, thiserror::Error)]
pub enum FetchError {
    #[error("user not found")]
    NotFound,
    #[error("too many requests queued for LeetCode")]
    Busy,
    #[error("upstream error: {0}")]
    Upstream(String),
}

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("{0}")]
    BadRequest(String),
    #[error("No LeetCode user with that username.")]
    NotFound,
    #[error("Too many requests. Try again in a minute.")]
    RateLimited,
    #[error("LeetCode is not responding right now. Try again shortly.")]
    Upstream,
    #[error("Lots of people are unwrapping right now. Retrying in a few seconds.")]
    Busy,
}

impl From<FetchError> for AppError {
    fn from(e: FetchError) -> Self {
        match e {
            FetchError::NotFound => AppError::NotFound,
            FetchError::Busy => AppError::Busy,
            FetchError::Upstream(msg) => {
                tracing::warn!(error = %msg, "upstream failure");
                AppError::Upstream
            }
        }
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, code) = match self {
            AppError::BadRequest(_) => (StatusCode::BAD_REQUEST, "bad_request"),
            AppError::NotFound => (StatusCode::NOT_FOUND, "not_found"),
            AppError::RateLimited => (StatusCode::TOO_MANY_REQUESTS, "rate_limited"),
            AppError::Upstream => (StatusCode::BAD_GATEWAY, "upstream"),
            AppError::Busy => (StatusCode::SERVICE_UNAVAILABLE, "busy"),
        };
        let body = Json(json!({ "error": code, "message": self.to_string() }));
        let retry_after = match self {
            AppError::Busy => Some("5"),
            AppError::RateLimited => Some("60"), // the per-IP window is one minute
            _ => None,
        };
        if let Some(secs) = retry_after {
            return (status, [(header::RETRY_AFTER, secs)], body).into_response();
        }
        (status, body).into_response()
    }
}
