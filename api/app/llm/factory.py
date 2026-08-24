"""LLM Provider Factory

Reads feature flags and returns appropriate LLM provider.
Supports:
- LlamaCppLLMProvider (opt-in, local)
- OpenCodeLLMProvider (external, text-only Responses API)
- OpenAILLMProvider (optional, cloud)
- MockLLMProvider (fallback)
"""

import logging
from pathlib import Path

from app.core.config import Settings
from app.llm.provider_base import LLMProvider
from app.llm.mock_provider import MockLLMProvider
from app.llm.openai_provider import OpenAILLMProvider
from app.llm.llamacpp_provider import LlamaCppLLMProvider
from app.llm.opencode_provider import OpenCodeLLMProvider

logger = logging.getLogger(__name__)


def _load_opencode_api_key(runtime: Settings) -> str:
    """Resolve the OpenCode credential without exposing it in logs or config output."""
    if runtime.CHAT_OPENCODE_API_KEY:
        return runtime.CHAT_OPENCODE_API_KEY.get_secret_value().strip()

    key_file = runtime.CHAT_OPENCODE_API_KEY_FILE
    if not key_file:
        return ""

    try:
        path = Path(key_file)
        if not path.is_file() or path.stat().st_size > 4_096:
            return ""
        return path.read_text(encoding="utf-8").strip()
    except (OSError, UnicodeError):
        return ""


def _create_opencode_provider(
    runtime: Settings,
    *,
    model: str | None = None,
    tier: str | None = None,
) -> LLMProvider:
    """Create a bounded OpenCode provider or apply the configured mock fallback."""
    strict = runtime.CHAT_LLM_STRICT
    if not runtime.CHAT_LLM_NETWORK_ENABLED:
        message = "CHAT_LLM_NETWORK_ENABLED=false"
        if strict:
            raise ValueError(f"{message} but CHAT_LLM_STRICT=true")
        logger.info("%s, using MockLLMProvider", message)
        return MockLLMProvider()

    api_key = _load_opencode_api_key(runtime)
    if not api_key:
        message = "CHAT_LLM_PROVIDER=opencode but CHAT_OPENCODE_API_KEY not set"
        if strict:
            raise ValueError(message)
        logger.warning("%s, falling back to MockLLMProvider", message)
        return MockLLMProvider()

    provider = OpenCodeLLMProvider(
        api_key=api_key,
        tier=tier or runtime.CHAT_OPENCODE_TIER,
        model=model,
        timeout=runtime.CHAT_OPENCODE_TIMEOUT_S,
        fallback_to_mock=not strict,
    )
    logger.info(
        "Using OpenCodeLLMProvider (tier=%s, model=%s, strict=%s)",
        provider.tier,
        provider.model,
        strict,
    )
    return provider

def get_llm_provider_from_env(config: Settings | None = None) -> LLMProvider:
    """
    Read feature flags and return appropriate LLM provider.

    Feature Flags (environment variables):
    - CHAT_LLM_PROVIDER: 'mock' | 'opencode' | 'openai_http' | 'llamacpp' (default: 'mock')
    - CHAT_LLM_STRICT: 'true' | 'false' (default: 'false')
    - CHAT_LLM_NETWORK_ENABLED: 'true' | 'false' (default: 'false')
    - CHAT_LLM_BASE_URL: Base URL with /v1 suffix (required for llamacpp/openai_http)
    - CHAT_LLM_MODEL: Model name (default varies by provider)
    - CHAT_OPENAI_API_KEY: OpenAI API key (required for openai_http)
    - CHAT_OPENAI_TIMEOUT_S: Timeout in seconds (default varies by provider)

    Returns:
        LLMProvider instance (LlamaCpp, OpenAI, or Mock)

    Behavior:
    1. If CHAT_LLM_PROVIDER=llamacpp:
       - Local LLM, ignores CHAT_LLM_NETWORK_ENABLED
       - Requires CHAT_LLM_BASE_URL
       - If strict=True and error → Raise exception
       - If strict=False and error → Fallback to Mock

    2. If CHAT_LLM_PROVIDER=openai_http:
       - Cloud LLM, respects CHAT_LLM_NETWORK_ENABLED
       - Requires CHAT_OPENAI_API_KEY
       - If strict=True and error → Raise exception
       - If strict=False and error → Fallback to Mock

    3. If CHAT_LLM_PROVIDER=opencode:
       - External Muse model via the text-only Responses API
       - Requires network opt-in and CHAT_OPENCODE_API_KEY

    4. If CHAT_LLM_PROVIDER=mock:
       - Always return MockLLMProvider

    5. Unknown provider → Fallback to Mock with warning
    """
    runtime = config or Settings()
    provider = runtime.CHAT_LLM_PROVIDER
    strict = runtime.CHAT_LLM_STRICT

    # =========================================================================
    # Local LLM (llamacpp) - ignores CHAT_LLM_NETWORK_ENABLED
    # =========================================================================
    if provider == "llamacpp":
        base_url = runtime.CHAT_LLM_BASE_URL
        if not base_url:
            msg = "CHAT_LLM_PROVIDER=llamacpp but CHAT_LLM_BASE_URL not set"
            if strict:
                raise ValueError(msg)
            logger.warning(f"{msg}, falling back to MockLLMProvider")
            return MockLLMProvider()

        model = runtime.CHAT_LLM_MODEL
        timeout = runtime.CHAT_OPENAI_TIMEOUT_S

        logger.info(
            f"Using LlamaCppLLMProvider (model={model}, base_url={base_url}, strict={strict})"
        )

        return LlamaCppLLMProvider(
            base_url=base_url,
            model=model,
            timeout=timeout,
            strict=strict
        )

    # =========================================================================
    # OpenCode (external) - fixed endpoints/models and text-only payloads
    # =========================================================================
    elif provider == "opencode":
        return _create_opencode_provider(runtime)

    # =========================================================================
    # OpenAI (external) - respects CHAT_LLM_NETWORK_ENABLED
    # =========================================================================
    elif provider == "openai_http":
        # Check network flag
        network_enabled = runtime.CHAT_LLM_NETWORK_ENABLED
        if not network_enabled:
            msg = "CHAT_LLM_NETWORK_ENABLED=false"
            if strict:
                raise ValueError(f"{msg} but CHAT_LLM_STRICT=true")
            logger.info(f"{msg}, using MockLLMProvider")
            return MockLLMProvider()

        # Check API key
        api_key = runtime.CHAT_OPENAI_API_KEY
        if not api_key:
            msg = "CHAT_LLM_PROVIDER=openai_http but CHAT_OPENAI_API_KEY not set"
            if strict:
                raise ValueError(msg)
            logger.warning(f"{msg}, falling back to MockLLMProvider")
            return MockLLMProvider()

        # Create OpenAI provider
        model = runtime.CHAT_OPENAI_MODEL
        timeout = runtime.CHAT_OPENAI_TIMEOUT_S

        logger.info(
            f"Using OpenAILLMProvider (model={model}, strict={strict})"
        )

        # Map strict to fallback_to_mock (opposite)
        fallback_to_mock = not strict

        return OpenAILLMProvider(
            api_key=api_key,
            model=model,
            timeout=timeout,
            fallback_to_mock=fallback_to_mock
        )

    # =========================================================================
    # Mock (explicit)
    # =========================================================================
    elif provider == "mock":
        logger.info("CHAT_LLM_PROVIDER=mock, using MockLLMProvider")
        return MockLLMProvider()

    # =========================================================================
    # Unknown provider → Fallback to Mock
    # =========================================================================
    else:
        logger.warning(
            f"Unknown CHAT_LLM_PROVIDER value: '{provider}', "
            f"falling back to MockLLMProvider"
        )
        return MockLLMProvider()


def get_provider_name(provider: LLMProvider) -> str:
    """Get human-readable name and config of provider instance."""
    if isinstance(provider, MockLLMProvider):
        return "MockLLMProvider"
    elif isinstance(provider, LlamaCppLLMProvider):
        return f"LlamaCppLLMProvider(model={provider.model}, base_url={provider.base_url}, strict={provider.strict})"
    elif isinstance(provider, OpenAILLMProvider):
        return f"OpenAILLMProvider(model={provider.model}, strict={not provider.fallback_to_mock})"
    elif isinstance(provider, OpenCodeLLMProvider):
        return (
            f"OpenCodeLLMProvider(tier={provider.tier}, model={provider.model}, "
            f"strict={not provider.fallback_to_mock})"
        )
    else:
        return f"Unknown({type(provider).__name__})"


def get_llm_provider_for_profile(
    profile_id: str,
    config: Settings | None = None,
) -> LLMProvider:
    """
    Get LLM provider for a specific profile ID.

    Reads profile configuration from profiles.py and creates appropriate provider.
    Each profile has its own service_url, enabling multi-model routing.

    Args:
        profile_id: Profile ID (e.g., "qwen3.5-9b", "phi-3-mini-4k-instruct")

    Returns:
        LLMProvider instance configured for the specified profile

    Raises:
        ValueError: If profile_id not found or provider unsupported
    """
    from app.llm.profiles import get_profile

    # Get profile configuration
    profile = get_profile(profile_id)

    runtime = config or Settings()
    if profile.provider == "opencode":
        tier = "go" if "/zen/go/" in profile.service_url else "zen"
        return _create_opencode_provider(runtime, model=profile.model, tier=tier)

    if profile.provider != "llamacpp":
        raise ValueError(f"Unsupported provider in profile: {profile.provider}")

    # Use service_url from profile (each profile maps to specific llama.cpp service)
    base_url = f"{profile.service_url.rstrip('/')}/v1"
    timeout = runtime.CHAT_OPENAI_TIMEOUT_S
    strict = runtime.CHAT_LLM_STRICT

    # Create provider with profile-specific model name and service URL
    logger.info(
        f"Creating LlamaCppLLMProvider for profile '{profile_id}' "
        f"(model={profile.model}, base_url={base_url})"
    )

    return LlamaCppLLMProvider(
        base_url=base_url,  # Use service_url from profile
        model=profile.model,  # Use model name from profile
        timeout=timeout,
        strict=strict
    )
