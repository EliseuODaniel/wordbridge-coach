#!/usr/bin/env python3
"""Bounded stress runner for every top-level WordBridge learning module.

The API target must be disposable unless ``--allow-persistent-target`` is passed.
TTS may point to a separate disposable service because it does not touch learner
data. Generated learner profiles always use the reserved ``E2E_Stress_`` prefix
and are removed in ``finally``.
"""

from __future__ import annotations

import argparse
import asyncio
from collections import Counter
import json
import time
import uuid
from typing import Any
from urllib.parse import urlparse

import httpx

from stress_learning_feedback import (
    cleanup_generated_users,
    create_chat_fixture,
    create_user,
    exercise_chat_connection,
    percentile,
    verify_rate_limit,
)


def full_sentence(card: dict[str, Any]) -> str:
    sentence = card["sentence"]
    gap = card["gap"]
    return f"{sentence[:gap['start']]}{card['correct_answer']}{sentence[gap['end']:]}"


async def health_heartbeat(
    client: httpx.AsyncClient,
    stop: asyncio.Event,
) -> dict[str, Any]:
    latencies: list[float] = []
    failures = 0
    while not stop.is_set():
        started = time.perf_counter()
        try:
            response = await client.get("/health", timeout=2)
            if response.status_code != 200:
                failures += 1
        except httpx.HTTPError:
            failures += 1
        latencies.append((time.perf_counter() - started) * 1000)
        try:
            await asyncio.wait_for(stop.wait(), timeout=0.2)
        except TimeoutError:
            pass
    return {
        "samples": len(latencies),
        "failures": failures,
        "p95_ms": percentile(latencies, 0.95),
        "max_ms": round(max(latencies, default=0.0), 2),
    }


async def exercise_contextual_worker(
    client: httpx.AsyncClient,
    user_id: str,
    *,
    mode: str,
    task_type: str,
    attempts: int,
    worker_index: int,
) -> dict[str, Any]:
    statuses: Counter[int] = Counter()
    latencies: list[float] = []
    contract_errors: list[str] = []
    correct_count = 0
    incorrect_count = 0
    exclude_card_id: str | None = None

    for attempt in range(attempts):
        started = time.perf_counter()
        try:
            card_response = await client.get(
                "/api/v1/cards/next-practice",
                params={
                    "user_id": user_id,
                    **({"exclude_card_id": exclude_card_id} if exclude_card_id else {}),
                },
            )
            statuses[card_response.status_code] += 1
            card_response.raise_for_status()
            card = card_response.json()
            required_card_fields = {
                "card_id", "sentence_id", "correct_answer", "sentence", "gap",
                "audio_sentence_url", "learning_phase", "content_context",
            }
            missing = required_card_fields.difference(card)
            if missing:
                contract_errors.append(f"missing card fields: {sorted(missing)}")
                continue

            should_be_correct = (attempt + worker_index) % 4 != 0
            answer = card["correct_answer"] if should_be_correct else "__stress_wrong_answer__"
            payload = {
                "answer": answer,
                "sentence_id": card["sentence_id"],
                "response_time_ms": 450 + attempt,
                "attempts": 1,
                "hints_used": 0,
                "help_kinds": [],
                "mode": mode,
                "task_type": task_type,
            }
            if mode == "listening":
                payload["stimulus_plays"] = 2
            answer_response = await client.post(
                f"/api/v1/cards/{card['card_id']}/answer",
                params={"user_id": user_id},
                json=payload,
            )
            statuses[answer_response.status_code] += 1
            answer_response.raise_for_status()
            result = answer_response.json()
            if result.get("correct") is not should_be_correct:
                contract_errors.append(
                    f"correctness mismatch attempt={attempt} expected={should_be_correct}"
                )
            elif should_be_correct:
                correct_count += 1
            else:
                incorrect_count += 1
            exclude_card_id = card["card_id"]
        except (httpx.HTTPError, KeyError, TypeError, ValueError) as error:
            contract_errors.append(f"{type(error).__name__}: {error}")
        finally:
            latencies.append((time.perf_counter() - started) * 1000)

    return {
        "ok": not contract_errors and correct_count + incorrect_count == attempts,
        "statuses": dict(statuses),
        "correct": correct_count,
        "incorrect": incorrect_count,
        "errors": contract_errors[:5],
        "latencies": latencies,
    }


async def stress_contextual_mode(
    client: httpx.AsyncClient,
    *,
    label: str,
    mode: str,
    task_type: str,
    users: int,
    attempts: int,
) -> dict[str, Any]:
    profiles = await asyncio.gather(*(
        create_user(client, f"{label}_{index}") for index in range(users)
    ))
    started = time.perf_counter()
    results = await asyncio.gather(*(
        exercise_contextual_worker(
            client,
            profile["id"],
            mode=mode,
            task_type=task_type,
            attempts=attempts,
            worker_index=index,
        )
        for index, profile in enumerate(profiles)
    ))
    elapsed = time.perf_counter() - started
    latencies = [value for result in results for value in result["latencies"]]
    status_counts: Counter[int] = Counter()
    for result in results:
        status_counts.update(result["statuses"])
    failures = [error for result in results for error in result["errors"]]
    operations = users * attempts * 2
    return {
        "users": users,
        "attempts_per_user": attempts,
        "operations": operations,
        "successful_workers": sum(result["ok"] for result in results),
        "failures": len(failures) + sum(not result["ok"] for result in results),
        "exceptions": failures[:8],
        "status_counts": dict(status_counts),
        "throughput_ops_s": round(operations / elapsed, 2),
        "elapsed_s": round(elapsed, 2),
        "latency_per_cycle_ms": {
            "p50": percentile(latencies, 0.50),
            "p95": percentile(latencies, 0.95),
            "max": round(max(latencies, default=0.0), 2),
        },
    }


def valid_wav(response: httpx.Response) -> bool:
    return (
        response.status_code == 200
        and response.headers.get("content-type", "").startswith("audio/wav")
        and len(response.content) > 44
        and response.content.startswith(b"RIFF")
        and response.content[8:12] == b"WAVE"
    )


async def stress_tts(
    tts_url: str,
    *,
    unique_requests: int,
    hot_requests: int,
    concurrency: int,
) -> dict[str, Any]:
    limits = httpx.Limits(max_connections=max(concurrency * 2, 20))
    async with httpx.AsyncClient(base_url=tts_url, timeout=120, limits=limits) as client:
        run_id = uuid.uuid4().hex

        async def fetch(text: str, identifier: str) -> tuple[bool, str, float]:
            started = time.perf_counter()
            response = await client.get(
                f"/api/tts/sentence/{identifier}",
                params={"text": text, "lang": "en"},
            )
            return (
                valid_wav(response),
                response.headers.get("x-cache", "missing"),
                (time.perf_counter() - started) * 1000,
            )

        cold_results = await asyncio.gather(*(
            fetch(
                f"WordBridge stress sentence number {index} for everyday listening.",
                f"cold-{run_id}-{index}",
            )
            for index in range(unique_requests)
        ))

        hot_text = "I take the bus to work every morning."
        warm = await fetch(hot_text, f"hot-{run_id}")
        semaphore = asyncio.Semaphore(concurrency)

        async def hot_one(index: int) -> tuple[bool, str, float]:
            async with semaphore:
                return await fetch(hot_text, f"hot-{run_id}-{index}")

        hot_started = time.perf_counter()
        hot_results = await asyncio.gather(*(hot_one(index) for index in range(hot_requests)))
        hot_elapsed = time.perf_counter() - hot_started
        hot_latencies = [result[2] for result in hot_results]

        shared_text = f"A shared uncached WordBridge request {run_id}."
        shared_results = await asyncio.gather(*(
            fetch(shared_text, f"shared-{run_id}-{index}") for index in range(concurrency)
        ))

    return {
        "cold_unique": {
            "requests": unique_requests,
            "valid": sum(result[0] for result in cold_results),
            "cache": dict(Counter(result[1] for result in cold_results)),
            "p95_ms": percentile([result[2] for result in cold_results], 0.95),
        },
        "hot_cache": {
            "warm_valid": warm[0],
            "requests": hot_requests,
            "valid": sum(result[0] for result in hot_results),
            "cache": dict(Counter(result[1] for result in hot_results)),
            "throughput_rps": round(hot_requests / hot_elapsed, 2),
            "p95_ms": percentile(hot_latencies, 0.95),
            "max_ms": round(max(hot_latencies, default=0.0), 2),
        },
        "same_key_cold_burst": {
            "requests": concurrency,
            "valid": sum(result[0] for result in shared_results),
            "cache": dict(Counter(result[1] for result in shared_results)),
            "p95_ms": percentile([result[2] for result in shared_results], 0.95),
        },
    }


async def stress_speaking(
    client: httpx.AsyncClient,
    tts_url: str,
    *,
    requests: int,
) -> dict[str, Any]:
    profile = await create_user(client, "speaking")
    card_response = await client.get(
        "/api/v1/cards/next-practice",
        params={"user_id": profile["id"]},
    )
    card_response.raise_for_status()
    card = card_response.json()
    expected_text = full_sentence(card)

    async with httpx.AsyncClient(base_url=tts_url, timeout=120) as tts_client:
        audio_response = await tts_client.get(
            f"/api/tts/sentence/speech-{uuid.uuid4().hex}",
            params={"text": expected_text, "lang": "en"},
        )
        if not valid_wav(audio_response):
            raise RuntimeError("TTS did not return a valid WAV fixture for speech stress")
        audio = audio_response.content

    capabilities = await client.get("/api/v1/speech/capabilities")
    capabilities.raise_for_status()
    capability_payload = capabilities.json()

    async def assess(index: int) -> dict[str, Any]:
        started = time.perf_counter()
        try:
            response = await client.post(
                "/api/v1/speech/assess",
                files={"audio": ("recording.wav", audio, "audio/wav")},
                data={
                    "expected_text": expected_text,
                    "language": "en",
                    "user_id": profile["id"],
                    "card_id": card["card_id"],
                    "sentence_id": card["sentence_id"],
                    "attempt_number": str((index % 20) + 1),
                    "reference_plays": "1",
                },
                timeout=180,
            )
            payload = response.json() if response.headers.get("content-type", "").startswith("application/json") else {}
            return {
                "ok": (
                    response.status_code == 200
                    and payload.get("stored") is False
                    and payload.get("provider") == "whisper.cpp"
                    and payload.get("local_processing") is True
                    and payload.get("expected_text") == expected_text
                    and isinstance(payload.get("words"), list)
                ),
                "status": response.status_code,
                "clarity": payload.get("clarity"),
                "transcript_words": len(str(payload.get("transcript", "")).split()),
                "latency_ms": (time.perf_counter() - started) * 1000,
            }
        except (httpx.HTTPError, ValueError) as error:
            return {
                "ok": False,
                "status": 0,
                "error": f"{type(error).__name__}: {error}",
                "latency_ms": (time.perf_counter() - started) * 1000,
            }

    started = time.perf_counter()
    results = await asyncio.gather(*(assess(index) for index in range(requests)))
    elapsed = time.perf_counter() - started
    latencies = [result["latency_ms"] for result in results]
    return {
        "capabilities": capability_payload,
        "requests": requests,
        "successful": sum(result["ok"] for result in results),
        "failures": sum(not result["ok"] for result in results),
        "statuses": dict(Counter(result["status"] for result in results)),
        "clarity": dict(Counter(result.get("clarity") for result in results)),
        "transcript_word_counts": sorted({result.get("transcript_words", 0) for result in results}),
        "elapsed_s": round(elapsed, 2),
        "latency_ms": {
            "p50": percentile(latencies, 0.50),
            "p95": percentile(latencies, 0.95),
            "max": round(max(latencies, default=0.0), 2),
        },
        "errors": [result.get("error") for result in results if result.get("error")][:5],
    }


async def stress_chat(
    client: httpx.AsyncClient,
    *,
    ws_url: str,
    origin: str,
    connections: int,
    draft_updates: int,
    timeout_seconds: float,
) -> dict[str, Any]:
    fixtures = await asyncio.gather(*(
        create_chat_fixture(client, index) for index in range(connections)
    ))
    results = await asyncio.gather(*(
        exercise_chat_connection(
            ws_url,
            origin,
            conversation_id,
            index,
            draft_updates,
            timeout_seconds,
        )
        for index, (_, conversation_id) in enumerate(fixtures)
    ), return_exceptions=True)
    exceptions = [f"{type(result).__name__}: {result}" for result in results if isinstance(result, Exception)]
    successful = [result for result in results if isinstance(result, dict)]
    latencies = [result["latency_ms"] for result in successful]
    rate_limit = await verify_rate_limit(ws_url, origin, fixtures[0][1])
    return {
        "connections": connections,
        "successful": sum(result["ok"] for result in successful),
        "failures": len(exceptions) + sum(not result["ok"] for result in successful),
        "exceptions": exceptions[:5],
        "latency_ms": {
            "p50": percentile(latencies, 0.50),
            "p95": percentile(latencies, 0.95),
            "max": round(max(latencies, default=0.0), 2),
        },
        "rate_limit": rate_limit,
    }


async def run(args: argparse.Namespace) -> dict[str, Any]:
    parsed = urlparse(args.api_url)
    if not args.allow_persistent_target and parsed.port in {8000, 3007}:
        raise RuntimeError(
            "Refusing the persistent local stack; use a disposable API port or pass "
            "--allow-persistent-target explicitly."
        )

    limits = httpx.Limits(max_connections=120, max_keepalive_connections=60)
    async with httpx.AsyncClient(base_url=args.api_url, timeout=45, limits=limits) as client:
        await cleanup_generated_users(client)
        stop_heartbeat = asyncio.Event()
        heartbeat_task = asyncio.create_task(health_heartbeat(client, stop_heartbeat))
        metrics_before = (await client.get("/api/v1/runtime/metrics")).json()
        try:
            practice = await stress_contextual_mode(
                client,
                label="practice",
                mode="lingvist",
                task_type="cloze_completion",
                users=args.study_users,
                attempts=args.study_attempts,
            )
            listening = await stress_contextual_mode(
                client,
                label="listening",
                mode="listening",
                task_type="listening_cloze",
                users=args.study_users,
                attempts=args.study_attempts,
            )
            tts = await stress_tts(
                args.tts_url,
                unique_requests=args.tts_unique_requests,
                hot_requests=args.tts_hot_requests,
                concurrency=args.tts_concurrency,
            )
            speaking = await stress_speaking(
                client,
                args.tts_url,
                requests=args.speech_requests,
            )
            chat = await stress_chat(
                client,
                ws_url=args.ws_url,
                origin=args.origin,
                connections=args.chat_connections,
                draft_updates=args.draft_updates,
                timeout_seconds=args.event_timeout_seconds,
            )
            metrics_after = (await client.get("/api/v1/runtime/metrics")).json()
        finally:
            stop_heartbeat.set()
            heartbeat = await heartbeat_task
            await cleanup_generated_users(client)

    return {
        "practice": practice,
        "listening": listening,
        "tts": tts,
        "speaking": speaking,
        "chat": chat,
        "heartbeat": heartbeat,
        "runtime_metrics_before": metrics_before,
        "runtime_metrics_after": metrics_after,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--api-url", default="http://127.0.0.1:18004")
    parser.add_argument("--ws-url", default="ws://127.0.0.1:18004")
    parser.add_argument("--origin", default="http://127.0.0.1:13010")
    parser.add_argument("--tts-url", default="http://127.0.0.1:18003")
    parser.add_argument("--study-users", type=int, default=12)
    parser.add_argument("--study-attempts", type=int, default=10)
    parser.add_argument("--tts-unique-requests", type=int, default=12)
    parser.add_argument("--tts-hot-requests", type=int, default=500)
    parser.add_argument("--tts-concurrency", type=int, default=20)
    parser.add_argument("--speech-requests", type=int, default=8)
    parser.add_argument("--chat-connections", type=int, default=12)
    parser.add_argument("--draft-updates", type=int, default=5)
    parser.add_argument("--event-timeout-seconds", type=float, default=240)
    parser.add_argument("--allow-persistent-target", action="store_true")
    args = parser.parse_args()

    result = asyncio.run(run(args))
    print(json.dumps(result, indent=2, sort_keys=True))
    failures = (
        result["practice"]["failures"]
        + result["listening"]["failures"]
        + (result["tts"]["cold_unique"]["requests"] - result["tts"]["cold_unique"]["valid"])
        + (result["tts"]["hot_cache"]["requests"] - result["tts"]["hot_cache"]["valid"])
        + result["speaking"]["failures"]
        + result["chat"]["failures"]
        + result["heartbeat"]["failures"]
    )
    if failures or not result["chat"]["rate_limit"]["ok"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
