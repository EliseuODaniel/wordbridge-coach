"""Lifecycle helpers for the Chat Coach websocket endpoint."""

from __future__ import annotations

import asyncio
from collections import deque
from contextlib import suppress
from dataclasses import dataclass
from typing import Awaitable, Callable

from fastapi import WebSocket, WebSocketDisconnect

from app.core.time import utc_now
from app.services.db_session_service import (
    complete_read_transaction,
    configure_long_lived_session,
    rollback_transaction,
)


@dataclass
class ChatWebSocketSessionDeps:
    """Injected dependencies used to run a websocket chat session."""

    session_factory: Callable[[], object]
    build_runtime: Callable[[object, str], object | None]
    make_handlers: Callable[[], object]
    route_event: Callable[..., Awaitable[None]]
    send_error: Callable[[WebSocket, str, str], Awaitable[None]]
    initialize_tracking: Callable[[str], None]
    now_ms_factory: Callable[[], int]
    logger: object
    max_events_per_minute: int = 180


def default_now_ms() -> int:
    """Return the current UTC timestamp in milliseconds."""
    return int(utc_now().timestamp() * 1000)


def build_chat_websocket_session_deps(
    session_factory: Callable[[], object],
    build_runtime: Callable[[object, str], object | None],
    make_handlers: Callable[[], object],
    route_event: Callable[..., Awaitable[None]],
    send_error: Callable[[WebSocket, str, str], Awaitable[None]],
    initialize_tracking: Callable[[str], None],
    now_ms_factory: Callable[[], int],
    logger: object,
    max_events_per_minute: int = 180,
) -> ChatWebSocketSessionDeps:
    """Build the dependency bundle used by the websocket session runner."""
    return ChatWebSocketSessionDeps(
        session_factory=session_factory,
        build_runtime=build_runtime,
        make_handlers=make_handlers,
        route_event=route_event,
        send_error=send_error,
        initialize_tracking=initialize_tracking,
        now_ms_factory=now_ms_factory,
        logger=logger,
        max_events_per_minute=max_events_per_minute,
    )


async def run_chat_websocket_session(
    websocket: WebSocket,
    conversation_id: str,
    deps: ChatWebSocketSessionDeps,
) -> None:
    """Run the full websocket lifecycle for a chat conversation."""
    await websocket.accept()
    db = deps.session_factory()
    # WebSocket sessions are long-lived. Keep loaded scalar state usable across
    # commits so read transactions can release their pool connection promptly.
    configure_long_lived_session(db)
    runtime = None
    draft_task: asyncio.Task[None] | None = None
    recent_event_times: deque[int] = deque()

    async def cancel_draft_task() -> None:
        nonlocal draft_task
        if draft_task is None:
            return
        if not draft_task.done():
            draft_task.cancel()
        with suppress(asyncio.CancelledError):
            await draft_task
        draft_task = None

    async def route_draft_event(data: dict, now_ms: int, handlers: object) -> None:
        """Run discardable live feedback without blocking submitted turns."""
        try:
            await deps.route_event(
                websocket=websocket,
                data=data,
                runtime=runtime,
                now_ms=now_ms,
                db=db,
                handlers=handlers,
                send_error=deps.send_error,
            )
        except asyncio.CancelledError:
            raise
        except Exception as error:
            deps.logger.exception("Draft feedback task failed: %s", error)
            try:
                await deps.send_error(
                    websocket,
                    message="Live draft feedback failed; the message composer remains available.",
                    code="DRAFT_FEEDBACK_ERROR",
                )
            except Exception:
                pass

    try:
        try:
            runtime = deps.build_runtime(db, conversation_id)
            complete_read_transaction(db)
        except Exception as error:
            rollback_transaction(db)
            deps.logger.error("[LLM_PROFILES] Failed to load preferences: %s", error)
            await deps.send_error(
                websocket,
                message=f"Failed to load LLM preferences: {str(error)}",
                code="PREFERENCES_ERROR",
            )
            await websocket.close()
            return

        if not runtime:
            await deps.send_error(
                websocket,
                message="Conversation not found",
                code="NOT_FOUND",
            )
            await websocket.close()
            return

        deps.initialize_tracking(str(runtime.conversation.id))
        handlers = deps.make_handlers()

        while True:
            data = await websocket.receive_json()
            event_type = data.get("type")
            deps.logger.info("[WS_RX] event_type=%s, data_keys=%s", event_type, list(data.keys()))
            now_ms = deps.now_ms_factory()
            cutoff_ms = now_ms - 60_000
            while recent_event_times and recent_event_times[0] <= cutoff_ms:
                recent_event_times.popleft()
            if len(recent_event_times) >= deps.max_events_per_minute:
                await deps.send_error(
                    websocket,
                    message="Too many realtime events. Wait a moment and reconnect.",
                    code="RATE_LIMITED",
                )
                await websocket.close()
                return
            recent_event_times.append(now_ms)

            if event_type in {"draft_update", "request_autocomplete"}:
                await cancel_draft_task()
                draft_task = asyncio.create_task(
                    route_draft_event(data, now_ms, handlers)
                )
                continue

            if event_type == "user_message":
                # A submitted turn always wins over expendable live analysis.
                await cancel_draft_task()

            await deps.route_event(
                websocket=websocket,
                data=data,
                runtime=runtime,
                now_ms=now_ms,
                db=db,
                handlers=handlers,
                send_error=deps.send_error,
            )

    except WebSocketDisconnect:
        deps.logger.info("WebSocket disconnected: conversation_id=%s", conversation_id)
    except Exception as error:
        deps.logger.exception("WebSocket error: %s", error)
        try:
            await deps.send_error(
                websocket,
                message=str(error),
                code="INTERNAL_ERROR",
            )
        except Exception:
            pass
    finally:
        await cancel_draft_task()
        if runtime is not None:
            closed_provider_ids: set[int] = set()
            for provider in (runtime.chat_provider, runtime.teacher_provider):
                if id(provider) in closed_provider_ids:
                    continue
                closed_provider_ids.add(id(provider))
                try:
                    await provider.close()
                except Exception as error:
                    deps.logger.warning("Failed to close chat provider: %s", error)
        db.close()
