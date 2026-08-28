"""Small, explicit browser-origin policy for WebSocket handshakes."""

from __future__ import annotations

from urllib.parse import urlsplit


def normalize_web_origin(value: str) -> str | None:
    """Return a canonical HTTP(S) origin or ``None`` for malformed input."""
    candidate = value.strip()
    if not candidate or candidate == "null":
        return None

    parsed = urlsplit(candidate)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return None
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        return None
    if parsed.path not in {"", "/"}:
        return None
    return f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"


def is_allowed_websocket_origin(origin: str | None, allowed_origins: list[str]) -> bool:
    """Apply an exact allowlist to browser handshakes.

    Native/local non-browser clients may omit ``Origin``. Browsers always send it,
    so a supplied malformed or unlisted value is rejected without weakening CLI
    and test clients that connect directly on the loopback interface.
    """
    if origin is None:
        return True

    normalized_origin = normalize_web_origin(origin)
    if normalized_origin is None:
        return False

    normalized_allowed = {
        normalized
        for value in allowed_origins
        if (normalized := normalize_web_origin(value)) is not None
    }
    return normalized_origin in normalized_allowed
