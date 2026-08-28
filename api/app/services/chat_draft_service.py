"""Draft-feedback orchestration helpers for Chat Coach websocket events."""

from dataclasses import dataclass
from typing import Awaitable, Callable

from fastapi import WebSocket
from sqlalchemy.orm import Session

from app.models import ChatConversation
from app.services.db_session_service import complete_read_transaction, rollback_transaction


@dataclass
class ChatDraftFeedbackState:
    """Mutable state used to throttle and reuse draft feedback."""

    micro_eval_timestamps: dict
    feedback_cache: dict
    last_draft_texts: dict
    min_interval_ms: int


@dataclass
class ChatDraftFeedbackHelpers:
    """Dependencies used by draft-related websocket handlers."""

    evaluate_draft_feedback: Callable[..., Awaitable[dict]]
    cache_draft_feedback: Callable[[str, str, dict], None]
    build_throttled_feedback: Callable[[dict, str, int], dict]
    autocomplete: Callable[..., Awaitable[dict]]
    build_context: Callable[..., list[dict]] | None = None


def _draft_context(
    conversation: ChatConversation,
    db: Session,
    build_context: Callable[..., list[dict]] | None,
) -> str:
    """Combine longitudinal memory with recent conversation-only turns."""
    sections = []
    session_summary = getattr(conversation, "session_summary", "")
    if session_summary:
        sections.append(f"Session memory:\n{session_summary}")
    if build_context and hasattr(db, "query"):
        messages = build_context(str(conversation.id), db, limit=6, exclude_system=True)
        if messages:
            recent = "\n".join(
                f"{message['role']}: {message['content']}" for message in messages
            )
            sections.append(f"Recent conversation:\n{recent}")
    return "\n\n".join(sections)


def _build_context_and_release_connection(
    conversation: ChatConversation,
    db: Session,
    build_context: Callable[..., list[dict]] | None,
) -> str:
    """Finish the short read transaction before awaiting an LLM provider."""
    try:
        context = _draft_context(conversation, db, build_context)
        complete_read_transaction(db)
        return context
    except Exception:
        rollback_transaction(db)
        raise


def should_run_micro_eval(
    last_draft_text: str,
    draft_text: str,
    now_ms: int,
    last_eval_ts: int,
    min_interval_ms: int,
) -> bool:
    """Decide whether a new micro-eval should run for the current draft."""
    text_changed = draft_text != last_draft_text
    time_passed_enough = (now_ms - last_eval_ts) >= min_interval_ms
    return text_changed and time_passed_enough


async def process_draft_update(
    websocket: WebSocket,
    data: dict,
    conversation: ChatConversation,
    now_ms: int,
    db: Session,
    state: ChatDraftFeedbackState,
    helpers: ChatDraftFeedbackHelpers,
) -> None:
    """Handle `draft_update` with throttle-aware feedback reuse."""
    draft_text = data.get("draft_text", "")
    conversation_id = str(conversation.id)
    last_draft_text = state.last_draft_texts.get(conversation_id, "")
    last_eval_ts = state.micro_eval_timestamps.get(conversation_id, 0)

    should_run = should_run_micro_eval(
        last_draft_text=last_draft_text,
        draft_text=draft_text,
        now_ms=now_ms,
        last_eval_ts=last_eval_ts,
        min_interval_ms=state.min_interval_ms,
    )

    if should_run:
        state.micro_eval_timestamps[conversation_id] = now_ms
        context = _build_context_and_release_connection(conversation, db, helpers.build_context)
        feedback = await helpers.evaluate_draft_feedback(
            conversation=conversation,
            draft_text=draft_text,
            now_ms=now_ms,
            context=context,
            include_grammar_check=True,
        )
        helpers.cache_draft_feedback(conversation_id, draft_text, feedback)
        await websocket.send_json(feedback)
        return

    last_feedback = state.feedback_cache.get(conversation_id)
    if last_feedback:
        await websocket.send_json(
            helpers.build_throttled_feedback(last_feedback, draft_text, now_ms)
        )


async def process_request_autocomplete(
    websocket: WebSocket,
    data: dict,
    conversation: ChatConversation,
    db: Session,
    state: ChatDraftFeedbackState,
    helpers: ChatDraftFeedbackHelpers,
) -> None:
    """Add a Muse suggestion to cached feedback without reevaluating the same draft."""
    draft_text = data.get("draft_text", "")
    context = _build_context_and_release_connection(conversation, db, helpers.build_context)
    conversation_id = str(conversation.id)
    cached_feedback = state.feedback_cache.get(conversation_id)
    if (
        cached_feedback
        and state.last_draft_texts.get(conversation_id) == draft_text
        and cached_feedback.get("ghost_suggestion")
    ):
        feedback = helpers.build_throttled_feedback(
            cached_feedback,
            draft_text,
            data.get("now_ms"),
        )
        await websocket.send_json(feedback)
        return

    autocomplete_result = await helpers.autocomplete(
        context=context,
        lesson_frame=conversation.lesson_frame_json,
        draft=draft_text,
        student_profile=conversation.student_profile_json,
    )

    cached_feedback = state.feedback_cache.get(conversation_id)
    if cached_feedback and state.last_draft_texts.get(conversation_id) == draft_text:
        feedback = helpers.build_throttled_feedback(
            cached_feedback,
            draft_text,
            data.get("now_ms"),
        )
        feedback["ghost_suggestion"] = autocomplete_result.get("ghost_suggestion", "")
    else:
        feedback = await helpers.evaluate_draft_feedback(
            conversation=conversation,
            draft_text=draft_text,
            now_ms=data.get("now_ms"),
            context=context,
            ghost_suggestion=autocomplete_result.get("ghost_suggestion", ""),
            include_grammar_check=True,
        )
        helpers.cache_draft_feedback(conversation_id, draft_text, feedback)

    await websocket.send_json(feedback)
