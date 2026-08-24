"""
LLM Profile Registry for Chat Coach

Defines available LLM models with their capabilities and requirements.
Models are identified by profile_id and can be selected for chat or teacher analysis.
"""

from typing import Dict, List, Literal
from pydantic import BaseModel, Field


class LLMProfile(BaseModel):
    """LLM model profile definition"""
    id: str
    name: str
    provider: str  # 'llamacpp', 'openai_http', 'mock'
    model: str  # Model filename or API model name
    service_url: str  # llama.cpp service URL (e.g., "http://llm:8080")
    context_window: int
    supports_streaming: bool
    supports_json: bool
    estimated_vram: str  # e.g., "5.4GB"
    quality_tier: str  # 'low', 'medium', 'high'
    speed_tier: str  # 'slow', 'medium', 'fast'
    description: str = ""
    supported_roles: List[Literal["chat", "teacher"]] = Field(
        default_factory=lambda: ["chat", "teacher"]
    )
    api_style: Literal["local", "responses", "chat_completions"] = "local"
    privacy_note: str = ""


# Available LLM profiles
# Each profile maps to a specific llama.cpp service (llm, llm_chat, llm_teacher)
LLM_PROFILES: Dict[str, LLMProfile] = {
    "muse-spark-1.2-contributor-free": LLMProfile(
        id="muse-spark-1.2-contributor-free",
        name="Muse Spark 1.2 Free",
        provider="opencode",
        model="muse-spark-1.2-contributor-free",
        service_url="https://opencode.ai/zen/v1/responses",
        context_window=131072,
        supports_streaming=True,
        supports_json=True,
        estimated_vram="0 GB local",
        quality_tier="high",
        speed_tier="medium",
        description="Tutor completo: conversa e análise pedagógica estruturada.",
        supported_roles=["chat", "teacher"],
        api_style="responses",
        privacy_note="Gratuito por tempo limitado; prompts e respostas podem ser usados para treinar modelos futuros.",
    ),
    "x-preview-f-free": LLMProfile(
        id="x-preview-f-free",
        name="Ox Alpha Free",
        provider="opencode",
        model="x-preview-f-free",
        service_url="https://opencode.ai/zen/v1/chat/completions",
        context_window=131072,
        supports_streaming=True,
        supports_json=False,
        estimated_vram="0 GB local",
        quality_tier="medium",
        speed_tier="fast",
        description="Alternativa rápida para conversa; não é usada na análise lateral.",
        supported_roles=["chat"],
        api_style="chat_completions",
        privacy_note="O provedor declara retenção zero e não uso dos dados para treinamento.",
    ),
    "qwen3.5-9b": LLMProfile(
        id="qwen3.5-9b",
        name="Qwen3.5 9B",
        provider="llamacpp",
        model="qwen3.5-9b",
        service_url="http://llm:8080",
        context_window=4096,
        supports_streaming=True,
        supports_json=True,
        estimated_vram="5.7GB",
        quality_tier="high",
        speed_tier="medium",
        description="Qwen3.5 9B Q4_K_S selected by the local pedagogical quality benchmark"
    ),
    "phi-3-mini-4k-instruct": LLMProfile(
        id="phi-3-mini-4k-instruct",
        name="Phi-3 Mini 4K Instruct",
        provider="llamacpp",
        model="phi-3-mini-4k-instruct",
        service_url="http://llm_chat:8081",
        context_window=4096,
        supports_streaming=True,
        supports_json=True,
        estimated_vram="2.3GB",
        quality_tier="medium",
        speed_tier="fast",
        description="Microsoft's compact 3.8B parameter model, fast and efficient"
    ),
    "qwen2.5-3b-instruct": LLMProfile(
        id="qwen2.5-3b-instruct",
        name="Qwen2.5 3B Instruct",
        provider="llamacpp",
        model="qwen2.5-3b-instruct",
        service_url="http://llm_teacher:8082",
        context_window=2048,
        supports_streaming=True,
        supports_json=True,
        estimated_vram="2.1GB",
        quality_tier="medium",
        speed_tier="fast",
        description="Faster but less accurate, ideal for quick teacher analysis"
    ),
}

# Default profiles (used when user has no preference set)
DEFAULT_PROFILES = {
    "llamacpp": {"chat": "qwen3.5-9b", "teacher": "qwen3.5-9b"},
    "opencode": {
        "chat": "muse-spark-1.2-contributor-free",
        "teacher": "muse-spark-1.2-contributor-free",
    },
}


def get_profile(profile_id: str) -> LLMProfile:
    """
    Get LLM profile by ID.

    Args:
        profile_id: Profile identifier (e.g., "qwen3.5-9b")

    Returns:
        LLMProfile object

    Raises:
        ValueError: If profile_id not found
    """
    if profile_id not in LLM_PROFILES:
        raise ValueError(f"Invalid profile_id: {profile_id}. Available: {list(LLM_PROFILES.keys())}")
    return LLM_PROFILES[profile_id]


def list_profiles(provider: str | None = None) -> List[LLMProfile]:
    """List all available LLM profiles."""
    profiles = list(LLM_PROFILES.values())
    return [profile for profile in profiles if profile.provider == provider] if provider else profiles


def get_default_chat_profile(provider: str = "llamacpp") -> str:
    """Get default profile ID for chat."""
    return DEFAULT_PROFILES.get(provider, DEFAULT_PROFILES["llamacpp"])["chat"]


def get_default_teacher_profile(provider: str = "llamacpp") -> str:
    """Get default profile ID for teacher analysis."""
    return DEFAULT_PROFILES.get(provider, DEFAULT_PROFILES["llamacpp"])["teacher"]


def validate_profile_id(
    profile_id: str,
    *,
    provider: str | None = None,
    role: Literal["chat", "teacher"] | None = None,
) -> bool:
    """Check if profile_id exists."""
    profile = LLM_PROFILES.get(profile_id)
    if profile is None:
        return False
    if provider and profile.provider != provider:
        return False
    return role is None or role in profile.supported_roles
