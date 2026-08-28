"""Pydantic schemas for LLM Profile management"""

from typing import Optional, List, Literal
from pydantic import BaseModel, ConfigDict, Field
from datetime import datetime
import uuid


# ============================================================================
# LLM Profile Schemas
# ============================================================================

class LLMProfileResponse(BaseModel):
    """Response schema for a single LLM profile"""
    model_config = ConfigDict(json_schema_extra={
        "example": {
            "id": "qwen3.5-9b",
            "name": "Qwen3.5 9B",
            "provider": "llamacpp",
            "model": "qwen3.5-9b",
            "service_url": "http://llm:8080",
            "context_window": 4096,
            "supports_streaming": True,
            "supports_json": True,
            "estimated_vram": "5.7GB",
            "quality_tier": "high",
            "speed_tier": "medium",
            "description": "Qwen3.5 9B Q4_K_S selected by the local pedagogical benchmark"
        }
    })

    id: str = Field(..., description="Profile ID (e.g., 'qwen3.5-9b')")
    name: str = Field(..., description="Human-readable name")
    provider: str = Field(..., description="Provider type (llamacpp, opencode, openai_http, mock)")
    model: str = Field(..., description="Model identifier")
    service_url: str = Field(..., description="llama.cpp service URL (e.g., 'http://llm:8080')")
    context_window: int = Field(..., description="Max context tokens")
    supports_streaming: bool = Field(..., description="Supports streaming responses")
    supports_json: bool = Field(..., description="Supports JSON mode")
    estimated_vram: str = Field(..., description="Estimated VRAM usage (e.g., '5.4GB')")
    quality_tier: str = Field(..., description="Quality tier (low, medium, high)")
    speed_tier: str = Field(..., description="Speed tier (slow, medium, fast)")
    description: str = Field(default="", description="Human-readable description")
    supported_roles: List[Literal["chat", "teacher"]] = Field(
        default_factory=lambda: ["chat", "teacher"],
        description="Functions for which this model passed the application contract",
    )
    api_style: Literal["local", "responses", "chat_completions"] = "local"
    privacy_note: str = Field(default="", description="Provider data-handling summary")

class LLMProfileListResponse(BaseModel):
    """Response schema for GET /api/v1/llm-profiles"""
    profiles: List[LLMProfileResponse] = Field(..., description="Available LLM profiles")
    runtime_provider: str = Field(..., description="Provider active for new chat sessions")
    requires_external_data_consent: bool = Field(
        ...,
        description="Whether chat text leaves the local runtime",
    )
    consent_policy_version: str | None = Field(
        default=None,
        description="Versioned consent receipt expected by the browser",
    )
    external_data_categories: List[str] = Field(default_factory=list)
    local_only_categories: List[str] = Field(default_factory=list)


# ============================================================================
# User LLM Preferences Schemas
# ============================================================================

class UserLLMPreferencesResponse(BaseModel):
    """Response schema for user's LLM preferences"""
    model_config = ConfigDict(json_schema_extra={
        "example": {
            "id": "660e8400-e29b-41d4-a716-446655440000",
            "user_id": "550e8400-e29b-41d4-a716-446655440000",
            "chat_model_profile": "qwen3.5-9b",
            "teacher_model_profile": "qwen3.5-9b",
            "created_at": "2025-12-26T15:00:00Z",
            "updated_at": "2025-12-26T15:00:00Z"
        }
    })

    id: str = Field(..., description="Preferences ID")
    user_id: str = Field(..., description="User ID")
    chat_model_profile: str = Field(..., description="Selected chat model profile ID")
    teacher_model_profile: str = Field(..., description="Selected teacher model profile ID")
    created_at: datetime = Field(..., description="Creation timestamp")
    updated_at: datetime = Field(..., description="Last update timestamp")

class UserLLMPreferencesUpdate(BaseModel):
    """Request schema for PUT /api/v1/users/me/llm-preferences"""
    model_config = ConfigDict(json_schema_extra={
        "example": {
            "chat_model_profile": "qwen3.5-9b",
            "teacher_model_profile": "qwen2.5-3b-instruct"
        }
    })

    chat_model_profile: Optional[str] = Field(
        None,
        description="Chat model profile ID (null = no change)"
    )
    teacher_model_profile: Optional[str] = Field(
        None,
        description="Teacher model profile ID (null = no change)"
    )
