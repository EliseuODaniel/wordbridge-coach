"""Configuration settings for WordBridge Coach API."""

from __future__ import annotations

import logging
import os
from typing import List, Union

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


logger = logging.getLogger(__name__)

_PLACEHOLDER_SECRETS = {
    "your-secret-key-change-in-production",
    "your-secret-key-change-in-production-please",
    "change-me",
    "changeme",
    "secret",
    "test-secret",
    "",
}
_KNOWN_ENVIRONMENTS = {"development", "local", "test", "testing", "staging", "production", "prod"}
_PRODUCTION_LIKE_ENVIRONMENTS = {"staging", "production", "prod"}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Project info
    PROJECT_NAME: str = "WordBridge Coach API"
    VERSION: str = "0.1.0"
    API_V1_STR: str = "/api/v1"
    DEBUG: bool = False
    ENVIRONMENT: str = "development"
    STRICT_CONFIG: bool = False
    
    # Security
    SECRET_KEY: str = Field(default="")
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 8  # 8 days
    
    # Database
    DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite:///./filltheword.db")
    
    # CORS
    ALLOWED_HOSTS: List[str] = ["http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:3007", "http://127.0.0.1:3007"]
    
    # TTS Service
    TTS_SERVICE_URL: str = "http://localhost:8001"
    AUDIO_CACHE_PATH: str = "./audio"

    # Local speech-to-text (optional Docker profile)
    SPEECH_ASR_URL: str = "http://asr:8080"
    SPEECH_ASR_TIMEOUT_S: int = Field(default=45, gt=0, le=120)
    SPEECH_ASR_HEALTH_TIMEOUT_S: float = Field(default=1.5, gt=0, le=10)
    SPEECH_ASR_MAX_BYTES: int = Field(default=8_388_608, ge=1024, le=25_165_824)
    SPEECH_ASR_MAX_DURATION_S: int = Field(default=30, ge=5, le=120)
    SPEECH_ASR_MAX_CONCURRENT: int = Field(default=1, ge=1, le=4)

    # Chat Coach providers and transport
    CHAT_LLM_PROVIDER: str = "mock"
    CHAT_LLM_BASE_URL: str | None = None
    CHAT_LLM_MODEL: str = "qwen3.5-9b"
    CHAT_LLM_STRICT: bool = False
    CHAT_LLM_NETWORK_ENABLED: bool = False
    CHAT_OPENAI_API_KEY: str | None = None
    CHAT_OPENAI_MODEL: str = "gpt-4o-mini"
    CHAT_OPENAI_TIMEOUT_S: int = Field(default=60, gt=0, le=600)
    CHAT_OPENCODE_API_KEY: SecretStr | None = None
    CHAT_OPENCODE_API_KEY_FILE: str | None = None
    CHAT_OPENCODE_TIER: str = "zen"
    CHAT_OPENCODE_TIMEOUT_S: int = Field(default=90, gt=0, le=600)
    CHAT_MICRO_EVAL_MIN_INTERVAL_MS: int = Field(default=250, ge=0, le=10000)
    CHAT_WS_MAX_EVENTS_PER_MINUTE: int = Field(default=180, ge=30, le=600)
    CHAT_DRAFT_GRAMMAR_PROVIDER: str = "heuristic"
    CHAT_LANGUAGETOOL_URL: str = "http://languagetool:8010"
    
    # SRS Settings
    DEFAULT_EASINESS_FACTOR: float = 2.5
    MIN_EASINESS_FACTOR: float = 1.3
    MAX_EASINESS_FACTOR: float = 2.5
    DEFAULT_NEW_CARDS_PER_DAY: int = 10
    MAX_NEW_CARDS_PER_DAY: int = 50
    
    @field_validator("ALLOWED_HOSTS", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v: Union[str, List[str]]) -> Union[List[str], str]:
        if isinstance(v, str) and not v.startswith("["):
            return [i.strip() for i in v.split(",")]
        elif isinstance(v, (list, str)):
            return v
        raise ValueError(v)

    @model_validator(mode="after")
    def _validate_runtime_invariants(self) -> "Settings":
        if not self.DATABASE_URL:
            raise ValueError("DATABASE_URL must be set")
        if not self.ALLOWED_HOSTS:
            raise ValueError("ALLOWED_HOSTS must contain at least one allowed origin")
        self.SECRET_KEY = self.SECRET_KEY.strip()
        self.CHAT_LLM_PROVIDER = self.CHAT_LLM_PROVIDER.lower().strip()
        self.CHAT_OPENCODE_TIER = self.CHAT_OPENCODE_TIER.lower().strip()
        if self.CHAT_OPENCODE_TIER not in {"zen", "go"}:
            raise ValueError("CHAT_OPENCODE_TIER must be 'zen' or 'go'")
        return self


def collect_runtime_issues() -> list[str]:
    """Return runtime configuration issues that should be reviewed before serving traffic."""
    issues = []
    normalized_secret = settings.SECRET_KEY.strip()
    normalized_env = settings.ENVIRONMENT.lower().strip()
    if normalized_env not in _KNOWN_ENVIRONMENTS:
        issues.append(
            f"ENVIRONMENT '{settings.ENVIRONMENT}' is not recognized. "
            f"Expected one of: {', '.join(sorted(_KNOWN_ENVIRONMENTS))}."
        )

    if not normalized_secret:
        issues.append("SECRET_KEY is empty; JWT sessions cannot be used safely.")
    elif normalized_secret.lower() in _PLACEHOLDER_SECRETS:
        issues.append(
            f"SECRET_KEY uses placeholder value '{normalized_secret}'. "
            "Replace with a generated secret in non-local environments."
        )

    if normalized_env in _PRODUCTION_LIKE_ENVIRONMENTS and settings.DEBUG:
        issues.append("Production-like environment must run with DEBUG=false.")

    return issues


def ensure_runtime_safety() -> list[str]:
    """Validate runtime safety and return blocking issues under strict mode."""
    issues = collect_runtime_issues()
    if settings.STRICT_CONFIG and issues:
        raise RuntimeError(
            "Strict runtime validation failed: " + "; ".join(issues)
        )
    return issues


settings = Settings()
