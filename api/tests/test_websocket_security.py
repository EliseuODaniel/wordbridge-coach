"""Tests for the browser-origin boundary on WebSocket handshakes."""

from app.core.websocket_security import (
    is_allowed_websocket_origin,
    normalize_web_origin,
)


def test_normalize_web_origin_accepts_only_origin_shaped_http_urls():
    assert normalize_web_origin("HTTPS://Example.COM/") == "https://example.com"
    assert normalize_web_origin("http://localhost:3007") == "http://localhost:3007"
    assert normalize_web_origin("https://example.com/path") is None
    assert normalize_web_origin("null") is None
    assert normalize_web_origin("file:///tmp/index.html") is None


def test_websocket_origin_policy_is_exact_and_keeps_native_clients_compatible():
    allowed = ["http://localhost:3007", "https://study.example.com"]

    assert is_allowed_websocket_origin(None, allowed) is True
    assert is_allowed_websocket_origin("http://localhost:3007/", allowed) is True
    assert is_allowed_websocket_origin("https://study.example.com", allowed) is True
    assert is_allowed_websocket_origin("https://evil.example.com", allowed) is False
    assert is_allowed_websocket_origin("null", allowed) is False
    assert is_allowed_websocket_origin("https://study.example.com/path", allowed) is False
