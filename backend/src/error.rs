use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;

/// Errors from fetching a profile. Clone so the cache can share it between waiters.
#[derive(Debug, Clone, thiserror::Error)]
pub enum FetchError {
    #[error("user not found")]
    NotFound,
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
}

impl From<FetchError> for AppError {
    fn from(e: FetchError) -> Self {
        match e {
            FetchError::NotFound => AppError::NotFound,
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
        };
        (status, Json(json!({ "error": code, "message": self.to_string() }))).into_response()
    }
}
