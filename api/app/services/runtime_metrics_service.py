"""Process-local, privacy-bounded operational aggregates.

No learner identifiers, prompts, messages, answers, paths, query strings, or
request bodies enter this registry. Values reset with the API process.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
from threading import Lock


_LATENCY_BUCKETS_MS = (50, 100, 250, 500, 1_000, 2_500, 5_000, 10_000, 30_000, 60_000, 120_000)


class RuntimeMetrics:
    def __init__(self) -> None:
        self._lock = Lock()
        self._started_at = datetime.now(timezone.utc)
        self._http: dict[tuple[str, str, str], dict[str, float | int]] = defaultdict(
            self._empty_aggregate
        )
        self._external: dict[tuple[str, str, str], dict[str, float | int]] = defaultdict(
            self._empty_aggregate
        )
        self._active_websockets: dict[str, int] = defaultdict(int)

    @staticmethod
    def _empty_aggregate() -> dict:
        return {
            "count": 0,
            "total_ms": 0.0,
            "max_ms": 0.0,
            "latency_buckets": [0] * len(_LATENCY_BUCKETS_MS),
        }

    @staticmethod
    def _observe(bucket: dict, key: tuple[str, ...], duration_ms: float) -> None:
        aggregate = bucket[key]
        bounded_duration = max(0.0, duration_ms)
        aggregate["count"] = int(aggregate["count"]) + 1
        aggregate["total_ms"] = float(aggregate["total_ms"]) + bounded_duration
        aggregate["max_ms"] = max(float(aggregate["max_ms"]), bounded_duration)
        latency_buckets = aggregate["latency_buckets"]
        for index, upper_bound in enumerate(_LATENCY_BUCKETS_MS):
            if bounded_duration <= upper_bound:
                latency_buckets[index] += 1

    def observe_http(self, *, method: str, route: str, status_class: str, duration_ms: float) -> None:
        with self._lock:
            self._observe(self._http, (method, route, status_class), duration_ms)

    def observe_external(self, *, provider: str, operation: str, outcome: str, duration_ms: float) -> None:
        with self._lock:
            self._observe(self._external, (provider, operation, outcome), duration_ms)

    def websocket_opened(self, channel: str) -> None:
        with self._lock:
            self._active_websockets[channel] += 1

    def websocket_closed(self, channel: str) -> None:
        with self._lock:
            self._active_websockets[channel] = max(0, self._active_websockets[channel] - 1)

    @staticmethod
    def _percentile(aggregate: dict, quantile: float) -> float:
        count = int(aggregate["count"])
        target = max(1, int((count * quantile) + 0.999999))
        for index, bucket_count in enumerate(aggregate["latency_buckets"]):
            if bucket_count >= target:
                return float(_LATENCY_BUCKETS_MS[index])
        return round(float(aggregate["max_ms"]), 2)

    @staticmethod
    def _serialize(bucket: dict[tuple[str, ...], dict[str, float | int]], names: tuple[str, ...]) -> list[dict]:
        rows = []
        for key, aggregate in sorted(bucket.items()):
            count = int(aggregate["count"])
            rows.append({
                **dict(zip(names, key, strict=True)),
                "count": count,
                "average_ms": round(float(aggregate["total_ms"]) / max(count, 1), 2),
                "p50_ms_upper_bound": RuntimeMetrics._percentile(aggregate, 0.5),
                "p95_ms_upper_bound": RuntimeMetrics._percentile(aggregate, 0.95),
                "max_ms": round(float(aggregate["max_ms"]), 2),
            })
        return rows

    def snapshot(self) -> dict:
        with self._lock:
            return {
                "scope": "process_local_aggregates",
                "started_at": self._started_at.isoformat(),
                "privacy": "No learner content, identifiers, paths, query strings, or request bodies are collected.",
                "http": self._serialize(self._http, ("method", "route", "status_class")),
                "external": self._serialize(self._external, ("provider", "operation", "outcome")),
                "active_websockets": dict(sorted(self._active_websockets.items())),
            }


runtime_metrics = RuntimeMetrics()
