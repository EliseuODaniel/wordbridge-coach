//! Standard HTTP error envelope matching `docs/V2_CONTRACTS.md §2.1`.

use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Serialize;
use serde_json::{json, Value};
use wb_core::policy::redact_secrets;
use wb_speech::SpeechError;
use wb_storage::StorageError;

#[derive(Debug, Serialize)]
struct ErrorBody {
    code: String,
    message: String,
    details: Value,
}

#[derive(Debug, Serialize)]
struct ErrorEnvelope {
    error: ErrorBody,
}

/// Unified HTTP API error converted into the standard JSON error envelope.
#[derive(Debug)]
pub struct ApiError {
    pub status: StatusCode,
    pub code: String,
    pub message: String,
    pub details: Value,
}

impl ApiError {
    pub fn new(status: StatusCode, code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            status,
            code: code.into(),
            message: redact_secrets(&message.into()),
            details: json!({}),
        }
    }

    pub fn with_details(mut self, details: Value) -> Self {
        self.details = details;
        self
    }

    pub fn bad_request(message: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, "BAD_REQUEST", message)
    }

    pub fn unauthorized(message: impl Into<String>) -> Self {
        Self::new(StatusCode::UNAUTHORIZED, "UNAUTHORIZED", message)
    }

    pub fn forbidden(message: impl Into<String>) -> Self {
        Self::new(StatusCode::FORBIDDEN, "FORBIDDEN", message)
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new(StatusCode::NOT_FOUND, "NOT_FOUND", message)
    }

    pub fn conflict(message: impl Into<String>) -> Self {
        Self::new(StatusCode::CONFLICT, "CONFLICT", message)
    }

    pub fn payload_too_large(message: impl Into<String>) -> Self {
        Self::new(StatusCode::PAYLOAD_TOO_LARGE, "PAYLOAD_TOO_LARGE", message)
    }

    pub fn unsupported_media_type(message: impl Into<String>) -> Self {
        Self::new(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "UNSUPPORTED_MEDIA_TYPE",
            message,
        )
    }

    pub fn service_unavailable(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self::new(StatusCode::SERVICE_UNAVAILABLE, code, message)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(StatusCode::INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", message)
    }
}

impl From<StorageError> for ApiError {
    fn from(err: StorageError) -> Self {
        match err {
            StorageError::NotFound(msg) => Self::not_found(msg),
            StorageError::Conflict(msg) => Self::conflict(msg),
            StorageError::Validation(msg) => Self::bad_request(msg),
            other => Self::internal(other.to_string()),
        }
    }
}

impl From<SpeechError> for ApiError {
    fn from(err: SpeechError) -> Self {
        match err {
            SpeechError::InvalidInput(msg) => Self::bad_request(msg),
            SpeechError::UnsupportedMediaType(msg) => Self::unsupported_media_type(msg),
            SpeechError::MagicBytesMismatch { declared } => {
                Self::bad_request(format!("Audio magic bytes do not match declared MIME '{declared}'"))
            }
            SpeechError::PayloadTooLarge {
                actual_bytes,
                max_bytes,
            } => Self::payload_too_large(format!(
                "Audio payload too large ({actual_bytes} bytes > {max_bytes} bytes limit)"
            )),
            SpeechError::DurationTooLong {
                actual_secs,
                max_secs,
            } => Self::bad_request(format!(
                "Audio duration too long ({actual_secs:.1}s > {max_secs:.1}s limit)"
            )),
            SpeechError::TtsUnavailable(msg) => Self::service_unavailable("TTS_UNAVAILABLE", msg),
            SpeechError::AsrUnavailable(msg) => Self::service_unavailable("ASR_UNAVAILABLE", msg),
            SpeechError::Timeout { timeout_secs } => Self::new(
                StatusCode::GATEWAY_TIMEOUT,
                "SPEECH_TIMEOUT",
                format!("Speech subprocess timed out after {timeout_secs}s"),
            ),
            other => Self::internal(other.to_string()),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let body = ErrorEnvelope {
            error: ErrorBody {
                code: self.code,
                message: self.message,
                details: self.details,
            },
        };
        (self.status, Json(body)).into_response()
    }
}

pub type ApiResult<T> = Result<T, ApiError>;
