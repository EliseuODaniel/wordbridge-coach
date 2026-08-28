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
        "p50_ms_upper_bound": 50.0,
        "p95_ms_upper_bound": 50.0,
        "max_ms": 30.0,
    }]
    assert snapshot["external"][0]["provider"] == "opencode"
    assert snapshot["active_websockets"] == {"chat": 0}
    serialized = str(snapshot).casefold()
    assert "answer=" not in serialized
    assert "user_id" not in serialized


def test_runtime_metrics_keep_bounded_latency_percentiles_without_raw_samples():
    metrics = RuntimeMetrics()
    for duration in (20, 80, 220, 900, 12_000, 180_000):
        metrics.observe_external(
            provider="opencode",
            operation="structured_attempt",
            outcome="success",
            duration_ms=duration,
        )

    row = metrics.snapshot()["external"][0]

    assert row["p50_ms_upper_bound"] == 250.0
    assert row["p95_ms_upper_bound"] == 180_000.0
    assert "latency_buckets" not in row
