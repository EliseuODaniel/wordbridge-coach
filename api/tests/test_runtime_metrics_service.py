from app.services.runtime_metrics_service import RuntimeMetrics


def test_runtime_metrics_expose_only_bounded_aggregates():
    metrics = RuntimeMetrics()
    metrics.observe_http(method="POST", route="/api/v1/cards/{card_id}/answer", status_class="2xx", duration_ms=10)
    metrics.observe_http(method="POST", route="/api/v1/cards/{card_id}/answer", status_class="2xx", duration_ms=30)
    metrics.observe_external(provider="opencode", operation="chat_stream", outcome="success", duration_ms=50)
    metrics.websocket_opened("chat")
    metrics.websocket_closed("chat")

    snapshot = metrics.snapshot()

    assert snapshot["scope"] == "process_local_aggregates"
    assert snapshot["http"] == [{
        "method": "POST",
        "route": "/api/v1/cards/{card_id}/answer",
        "status_class": "2xx",
        "count": 2,
        "average_ms": 20.0,
        "max_ms": 30.0,
    }]
    assert snapshot["external"][0]["provider"] == "opencode"
    assert snapshot["active_websockets"] == {"chat": 0}
    serialized = str(snapshot).casefold()
    assert "answer=" not in serialized
    assert "user_id" not in serialized
