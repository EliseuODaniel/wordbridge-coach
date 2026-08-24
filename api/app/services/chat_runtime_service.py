"""Runtime helpers for Chat Coach websocket sessions."""

import logging
from dataclasses import dataclass
from typing import Awaitable, Callable, Optional

from fastapi import WebSocket
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.llm.factory import get_llm_provider_for_profile, get_llm_provider_from_env
from app.llm.provider_base import LLMProvider
from app.models import ChatConversation
from pydantic import ValidationError

from app.schemas.chat import DraftUpdate, ErrorOut, Ping, Pong, RequestAutocomplete, UserMessageIn
from app.services.user_llm_preferences_service import get_user_model_profiles

logger = logging.getLogger(__name__)


@dataclass
class ChatWebSocketRuntime:
    """Resolved runtime dependencies for a chat websocket session."""

    conversation: ChatConversation
    chat_provider: LLMProvider
    teacher_provider: LLMProvider


@dataclass
class ChatWebSocketHandlers:
    """Collection of event handlers used by the websocket router."""

    draft_update: Callable[[WebSocket, dict, ChatConversation, int, Session], Awaitable[None]]
    request_autocomplete: Callable[[WebSocket, dict, ChatConversation, Session], Awaitable[None]]
    user_message: Callable[[WebSocket, dict, ChatConversation, Session, object, object], Awaitable[None]]


def build_ws_error_payload(message: str, code: str) -> dict:
    """Build a standardized websocket error payload."""
    return ErrorOut(type="error", message=message, code=code).model_dump()


def get_websocket_conversation(db: Session, conversation_id: str) -> Optional[ChatConversation]:
    """Load the chat conversation for a websocket connection."""
    with db.begin():
        return db.query(ChatConversation).filter(
            ChatConversation.id == conversation_id
        ).first()


def load_chat_providers_for_conversation(
    db: Session,
    conversation: ChatConversation,
    config: Settings | None = None,
) -> tuple[LLMProvider, LLMProvider]:
    """Load the chat and teacher LLM providers for a conversation."""
    runtime = config or Settings()
    if runtime.CHAT_LLM_PROVIDER not in {"llamacpp", "opencode"}:
        provider = get_llm_provider_from_env(runtime)
        return provider, provider

    profiles = get_user_model_profiles(db, conversation.user_id, runtime.CHAT_LLM_PROVIDER)
    chat_profile_id = profiles["chat_model_profile"]
    teacher_profile_id = profiles["teacher_model_profile"]

    logger.info(
        f"[LLM_PROFILES] conv={str(conversation.id)[:8]}, user={conversation.user_id} "
        f"chat={chat_profile_id}, teacher={teacher_profile_id}"
    )

    chat_provider = get_llm_provider_for_profile(chat_profile_id, runtime)
    teacher_provider = (
        chat_provider
        if teacher_profile_id == chat_profile_id
        else get_llm_provider_for_profile(teacher_profile_id, runtime)
    )
    return chat_provider, teacher_provider


def build_chat_websocket_runtime(db: Session, conversation_id: str) -> Optional[ChatWebSocketRuntime]:
    """Resolve conversation and providers required to run a websocket session."""
    conversation = get_websocket_conversation(db, conversation_id)
    if not conversation:
        return None

    chat_provider, teacher_provider = load_chat_providers_for_conversation(db, conversation)
    return ChatWebSocketRuntime(
        conversation=conversation,
        chat_provider=chat_provider,
        teacher_provider=teacher_provider,
    )


async def route_websocket_event(
    websocket: WebSocket,
    data: dict,
    runtime: ChatWebSocketRuntime,
    now_ms: int,
    db: Session,
    handlers: ChatWebSocketHandlers,
    send_error: Callable[[WebSocket, str, str], Awaitable[None]],
) -> None:
    """Dispatch websocket events to the correct chat handler."""
    event_type = data.get("type")

    event_schemas = {
        "draft_update": DraftUpdate,
        "request_autocomplete": RequestAutocomplete,
        "user_message": UserMessageIn,
        "ping": Ping,
    }
    event_schema = event_schemas.get(event_type)
    if event_schema is None:
        await send_error(
            websocket,
            message=f"Unknown event type: {event_type}",
            code="UNKNOWN_EVENT",
        )
        return

    try:
        data = event_schema.model_validate(data).model_dump()
    except ValidationError:
        await send_error(
            websocket,
            message="Invalid event payload",
            code="INVALID_EVENT",
        )
        return

    event_conversation_id = data.get("conversation_id")
    if event_conversation_id is not None and event_conversation_id != str(runtime.conversation.id):
        await send_error(
            websocket,
            message="Event conversation does not match the active websocket",
            code="CONVERSATION_MISMATCH",
        )
        return

    if event_type == "draft_update":
        await handlers.draft_update(websocket, data, runtime.conversation, now_ms, db)
    elif event_type == "request_autocomplete":
        await handlers.request_autocomplete(websocket, data, runtime.conversation, db)
    elif event_type == "user_message":
        await handlers.user_message(
            websocket,
            data,
            runtime.conversation,
            db,
            runtime.chat_provider,
            runtime.teacher_provider,
        )
    elif event_type == "ping":
        await websocket.send_json(Pong(type="pong", ts=data.get("ts", now_ms)).model_dump())
