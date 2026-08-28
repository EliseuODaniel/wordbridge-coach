#!/usr/bin/env python3
"""Bounded local stress check for Practice insights and Chat Coach feedback.

The target must be a disposable WordBridge stack. The script creates profiles,
exercises HTTP and WebSocket contracts, prints aggregate measurements, and
deletes every profile it created.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import time
import uuid
from collections import Counter
from typing import Any

import httpx
import websockets


def percentile(values: list[float], quantile: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, math.ceil(quantile * len(ordered)) - 1))
    return round(ordered[index], 2)


async def create_user(client: httpx.AsyncClient, label: str) -> dict[str, Any]:
    response = await client.post(
        "/api/v1/users/",
        json={
            "username": f"E2E_Stress_{label}_{uuid.uuid4().hex[:10]}",
            "language_preference": "pt",
            "target_language": "en",
            "word_goal_rank": 100,
            "mode": "lingvist",
        },
    )
    response.raise_for_status()
    return response.json()


async def cleanup_generated_users(client: httpx.AsyncClient) -> int:
    response = await client.get("/api/v1/users/")
    response.raise_for_status()
    users = response.json()
    generated = [user for user in users if user.get("username", "").startswith("E2E_Stress_")]
    results = await asyncio.gather(*(
        client.delete(f"/api/v1/users/{user['id']}") for user in generated
    ), return_exceptions=True)
    return sum(
        isinstance(result, httpx.Response) and result.is_success
        for result in results
    )


async def prepare_insight_data(client: httpx.AsyncClient, user_id: str, attempts: int) -> dict[str, Any]:
    card_response = await client.get("/api/v1/cards/next-practice", params={"user_id": user_id})
    card_response.raise_for_status()
    card = card_response.json()

    for attempt in range(attempts):
        answer = card["correct_answer"] if attempt % 3 else "__stress_wrong_answer__"
        response = await client.post(
            f"/api/v1/cards/{card['card_id']}/answer",
            params={"user_id": user_id},
            json={
                "answer": answer,
                "sentence_id": card["sentence_id"],
                "response_time_ms": 500 + attempt,
                "attempts": 1,
                "hints_used": 0,
                "help_kinds": [],
                "mode": "lingvist",
                "task_type": "cloze_completion",
            },
        )
        response.raise_for_status()

    return card


async def stress_insights(
    client: httpx.AsyncClient,
    user_id: str,
    card: dict[str, Any],
    request_count: int,
    concurrency: int,
) -> dict[str, Any]:
    endpoints = [
        f"/api/v1/insights/word-by-card/{card['card_id']}",
        f"/api/v1/insights/user/{user_id}/recent?responses=100",
        f"/api/v1/insights/user/{user_id}/themes",
        f"/api/v1/insights/user/{user_id}/daily?days=30",
    ]
    semaphore = asyncio.Semaphore(concurrency)
    latencies_ms: list[float] = []
    statuses: Counter[int] = Counter()

    async def request_one(index: int) -> None:
        async with semaphore:
            started = time.perf_counter()
            try:
                response = await client.get(endpoints[index % len(endpoints)])
                statuses[response.status_code] += 1
                if response.status_code == 200:
                    response.json()
            except httpx.HTTPError:
                statuses[0] += 1
            finally:
                latencies_ms.append((time.perf_counter() - started) * 1000)

    started = time.perf_counter()
    await asyncio.gather(*(request_one(index) for index in range(request_count)))
    elapsed = time.perf_counter() - started
    return {
        "requests": request_count,
        "concurrency": concurrency,
        "status_counts": dict(statuses),
        "errors": request_count - statuses[200],
        "throughput_rps": round(request_count / elapsed, 2),
        "elapsed_s": round(elapsed, 2),
        "latency_ms": {
            "p50": percentile(latencies_ms, 0.50),
            "p95": percentile(latencies_ms, 0.95),
            "p99": percentile(latencies_ms, 0.99),
            "max": round(max(latencies_ms, default=0.0), 2),
        },
    }


async def create_chat_fixture(client: httpx.AsyncClient, index: int) -> tuple[str, str]:
    user = await create_user(client, f"chat_{index}")
    response = await client.post(
        "/api/v1/chat/conversations",
        json={"user_id": user["id"], "title": f"Stress chat {index}"},
    )
    response.raise_for_status()
    return user["id"], response.json()["id"]


async def exercise_chat_connection(
    ws_base_url: str,
    origin: str,
    conversation_id: str,
    index: int,
    draft_updates: int,
    event_timeout_seconds: float,
) -> dict[str, Any]:
    started = time.perf_counter()
    final_draft = f"i go to school yesterday {index}."
    client_message_id = f"stress-{index}-{uuid.uuid4().hex}"
    observed: set[str] = set()
    feedback_dimensions: set[str] = set()
    latest_draft_seen = False
    submitted_feedback_seen = False
    received_feedback_drafts: list[str] = []

    async with websockets.connect(
        f"{ws_base_url}/api/v1/chat/ws/{conversation_id}",
        origin=origin,
        open_timeout=10,
        close_timeout=5,
        max_size=65_536,
    ) as websocket:
        for draft_index in range(draft_updates):
            draft = final_draft if draft_index == draft_updates - 1 else f"i go {draft_index}"
            await websocket.send(json.dumps({
                "type": "draft_update",
                "conversation_id": conversation_id,
                "draft_text": draft,
                "cursor": len(draft),
                "client_ts_ms": int(time.time() * 1000),
            }))
            await asyncio.sleep(0.015)

        if draft_updates:
            try:
                async with asyncio.timeout(event_timeout_seconds):
                    while not latest_draft_seen:
                        event = json.loads(await websocket.recv())
                        if event.get("type") == "draft_feedback":
                            received_feedback_drafts.append(event.get("draft", ""))
                            latest_draft_seen = event.get("draft") == final_draft
                            feedback_dimensions = set((event.get("bar_score_components") or {}).keys())
                        elif event.get("type") == "error":
                            raise RuntimeError(f"draft error: {event}")
            except TimeoutError as error:
                raise RuntimeError(
                    f"latest draft timeout; received={received_feedback_drafts[-3:]}"
                ) from error

        await websocket.send(json.dumps({
            "type": "user_message",
            "conversation_id": conversation_id,
            "client_message_id": client_message_id,
            "content": final_draft,
            "client_ts_ms": int(time.time() * 1000),
        }))

        required = {"user_message_accepted", "assistant_done", "teacher_analysis"}
        try:
            async with asyncio.timeout(event_timeout_seconds):
                while not (required.issubset(observed) and submitted_feedback_seen):
                    event = json.loads(await websocket.recv())
                    event_type = event.get("type")
                    if event_type == "error":
                        raise RuntimeError(f"turn error: {event}")
                    if event_type == "draft_feedback":
                        received_feedback_drafts.append(event.get("draft", ""))
                    if event_type == "draft_feedback" and event.get("draft") == final_draft:
                        submitted_feedback_seen = True
                        latest_draft_seen = True
                        feedback_dimensions = set((event.get("bar_score_components") or {}).keys())
                    if event_type in required:
                        observed.add(event_type)
        except TimeoutError as error:
            raise RuntimeError(
                "submitted turn timeout; "
                f"events={sorted(observed)} feedback_drafts={received_feedback_drafts[-3:]}"
            ) from error

    expected_dimensions = {"spelling", "grammar", "syntax", "lesson_alignment", "naturalness"}
    return {
        "ok": (
            latest_draft_seen
            and submitted_feedback_seen
            and required.issubset(observed)
            and feedback_dimensions == expected_dimensions
        ),
        "latest_draft_seen": latest_draft_seen,
        "submitted_feedback_seen": submitted_feedback_seen,
        "events": sorted(observed),
        "feedback_dimensions": sorted(feedback_dimensions),
        "latency_ms": round((time.perf_counter() - started) * 1000, 2),
    }


async def verify_rate_limit(ws_base_url: str, origin: str, conversation_id: str) -> dict[str, Any]:
    async with websockets.connect(
        f"{ws_base_url}/api/v1/chat/ws/{conversation_id}",
        origin=origin,
        open_timeout=10,
        close_timeout=5,
    ) as websocket:
        for index in range(181):
            await websocket.send(json.dumps({"type": "ping", "ts": index}))

        for _ in range(182):
            try:
                event = json.loads(await asyncio.wait_for(websocket.recv(), timeout=10))
            except websockets.ConnectionClosed:
                break
            if event.get("type") == "error" and event.get("code") == "RATE_LIMITED":
                return {"ok": True, "code": "RATE_LIMITED"}

    return {"ok": False, "code": None}


async def run(args: argparse.Namespace) -> dict[str, Any]:
    created_user_ids: list[str] = []
    limits = httpx.Limits(max_connections=max(100, args.insight_concurrency * 2), max_keepalive_connections=50)
    async with httpx.AsyncClient(base_url=args.api_url, timeout=30, limits=limits) as client:
        await cleanup_generated_users(client)
        metrics_before = (await client.get("/api/v1/runtime/metrics")).json()
        try:
            insight_user = await create_user(client, "insights")
            created_user_ids.append(insight_user["id"])
            card = await prepare_insight_data(client, insight_user["id"], args.practice_attempts)

            recent = (await client.get(
                f"/api/v1/insights/user/{insight_user['id']}/recent?responses=100"
            )).json()
            assert recent["metrics"]["session_cards"] == args.practice_attempts
            assert all(item["word"] != "word_placeholder" for item in recent["recent_responses"])

            insight_result = await stress_insights(
                client,
                insight_user["id"],
                card,
                args.insight_requests,
                args.insight_concurrency,
            )

            fixtures = await asyncio.gather(*(
                create_chat_fixture(client, index) for index in range(args.chat_connections)
            ))
            created_user_ids.extend(user_id for user_id, _ in fixtures)
            chat_results = await asyncio.gather(*(
                exercise_chat_connection(
                    args.ws_url,
                    args.origin,
                    conversation_id,
                    index,
                    args.draft_updates,
                    args.event_timeout_seconds,
                )
                for index, (_, conversation_id) in enumerate(fixtures)
            ), return_exceptions=True)

            chat_failures = [str(result) for result in chat_results if isinstance(result, Exception)]
            successful_chat_results = [result for result in chat_results if isinstance(result, dict)]
            chat_latencies = [result["latency_ms"] for result in successful_chat_results]
            rate_limit_result = await verify_rate_limit(args.ws_url, args.origin, fixtures[0][1])
            metrics_after = (await client.get("/api/v1/runtime/metrics")).json()

            return {
                "insights": insight_result,
                "chat": {
                    "connections": args.chat_connections,
                    "successful": sum(result["ok"] for result in successful_chat_results),
                    "failures": len(chat_failures) + sum(not result["ok"] for result in successful_chat_results),
                    "exceptions": chat_failures[:5],
                    "latency_ms": {
                        "p50": percentile(chat_latencies, 0.50),
                        "p95": percentile(chat_latencies, 0.95),
                        "p99": percentile(chat_latencies, 0.99),
                        "max": round(max(chat_latencies, default=0.0), 2),
                    },
                    "rate_limit": rate_limit_result,
                },
                "runtime_metrics_before": metrics_before,
                "runtime_metrics_after": metrics_after,
            }
        finally:
            await asyncio.gather(*(
                client.delete(f"/api/v1/users/{user_id}") for user_id in created_user_ids
            ), return_exceptions=True)
            await cleanup_generated_users(client)


async def cleanup_only(api_url: str) -> int:
    async with httpx.AsyncClient(base_url=api_url, timeout=30) as client:
        return await cleanup_generated_users(client)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--api-url", default="http://127.0.0.1:18002")
    parser.add_argument("--ws-url", default="ws://127.0.0.1:18002")
    parser.add_argument("--origin", default="http://127.0.0.1:13009")
    parser.add_argument("--practice-attempts", type=int, default=40)
    parser.add_argument("--insight-requests", type=int, default=4000)
    parser.add_argument("--insight-concurrency", type=int, default=40)
    parser.add_argument("--chat-connections", type=int, default=20)
    parser.add_argument("--draft-updates", type=int, default=5)
    parser.add_argument(
        "--event-timeout-seconds",
        type=float,
        default=240,
        help="Per-phase WebSocket deadline; keep high for opt-in remote-provider proofs.",
    )
    parser.add_argument("--cleanup-only", action="store_true")
    args = parser.parse_args()

    if args.cleanup_only:
        removed = asyncio.run(cleanup_only(args.api_url))
        print(json.dumps({"removed_profiles": removed}))
        return

    result = asyncio.run(run(args))
    print(json.dumps(result, indent=2, sort_keys=True))
    if result["insights"]["errors"] or result["chat"]["failures"] or not result["chat"]["rate_limit"]["ok"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
