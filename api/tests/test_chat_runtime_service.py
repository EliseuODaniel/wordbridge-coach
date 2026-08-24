import asyncio
from types import SimpleNamespace

from app.core.config import Settings
from app.llm.mock_provider import MockLLMProvider
from app.services import chat_runtime_service
from app.services.chat_runtime_service import (
    ChatWebSocketHandlers,
    ChatWebSocketRuntime,
    build_chat_websocket_runtime,
    build_ws_error_payload,
    route_websocket_event,
    load_chat_providers_for_conversation,
)


class FakeWebSocket:
    def __init__(self):
        self.sent = []

    async def send_json(self, payload):
        self.sent.append(payload)


def test_build_ws_error_payload_uses_expected_schema():
    payload = build_ws_error_payload("Conversation not found", "NOT_FOUND")

    assert payload == {
        "type": "error",
        "message": "Conversation not found",
        "code": "NOT_FOUND",
    }


def test_build_chat_websocket_runtime_returns_none_when_conversation_is_missing(monkeypatch):
    monkeypatch.setattr(
        chat_runtime_service,
        "get_websocket_conversation",
        lambda db, conversation_id: None,
    )

    runtime = build_chat_websocket_runtime(db=object(), conversation_id="missing")

    assert runtime is None


def test_build_chat_websocket_runtime_loads_conversation_and_providers(monkeypatch):
    conversation = SimpleNamespace(id="conv-1", user_id="user-1")
    chat_provider = object()
    teacher_provider = object()

    monkeypatch.setattr(
        chat_runtime_service,
        "get_websocket_conversation",
        lambda db, conversation_id: conversation,
    )
    monkeypatch.setattr(
        chat_runtime_service,
        "load_chat_providers_for_conversation",
        lambda db, loaded_conversation: (chat_provider, teacher_provider),
    )

    runtime = build_chat_websocket_runtime(db=object(), conversation_id="conv-1")

    assert runtime == ChatWebSocketRuntime(
        conversation=conversation,
        chat_provider=chat_provider,
        teacher_provider=teacher_provider,
    )


def test_mock_runtime_does_not_load_llamacpp_profiles(monkeypatch):
    conversation = SimpleNamespace(id="conv-1", user_id="user-1")

    def fail_if_profiles_are_loaded(*args, **kwargs):
        raise AssertionError("mock runtime must not resolve llama.cpp profiles")

    monkeypatch.setattr(
        chat_runtime_service,
        "get_user_model_profiles",
        fail_if_profiles_are_loaded,
    )

    chat_provider, teacher_provider = load_chat_providers_for_conversation(
        db=object(),
        conversation=conversation,
        config=Settings(CHAT_LLM_PROVIDER="mock"),
    )

    assert isinstance(chat_provider, MockLLMProvider)
    assert teacher_provider is chat_provider


def test_opencode_runtime_resolves_distinct_user_profiles(monkeypatch):
    conversation = SimpleNamespace(id="conv-1", user_id="user-1")
    calls = []
    muse_provider = object()
    ox_provider = object()

    monkeypatch.setattr(
        chat_runtime_service,
        "get_user_model_profiles",
        lambda db, user_id, provider: {
            "chat_model_profile": "x-preview-f-free",
            "teacher_model_profile": "muse-spark-1.2-contributor-free",
        },
    )

    def build_provider(profile_id, runtime):
        calls.append(profile_id)
        return ox_provider if profile_id == "x-preview-f-free" else muse_provider

    monkeypatch.setattr(chat_runtime_service, "get_llm_provider_for_profile", build_provider)

    chat_provider, teacher_provider = load_chat_providers_for_conversation(
        db=object(),
        conversation=conversation,
        config=Settings(CHAT_LLM_PROVIDER="opencode"),
    )

    assert calls == ["x-preview-f-free", "muse-spark-1.2-contributor-free"]
    assert chat_provider is ox_provider
    assert teacher_provider is muse_provider


def test_route_websocket_event_dispatches_user_message():
    websocket = FakeWebSocket()
    runtime = ChatWebSocketRuntime(
        conversation=SimpleNamespace(id="conv-1"),
        chat_provider=object(),
        teacher_provider=object(),
    )
    calls = []

    async def draft_update(*args):
        calls.append(("draft_update", args))

    async def request_autocomplete(*args):
        calls.append(("request_autocomplete", args))

    async def user_message(*args):
        calls.append(("user_message", args))

    handlers = ChatWebSocketHandlers(
        draft_update=draft_update,
        request_autocomplete=request_autocomplete,
        user_message=user_message,
    )

    async def send_error(*args, **kwargs):
        raise AssertionError("send_error should not be called for user_message")

    async def run():
        await route_websocket_event(
            websocket=websocket,
            data={
                "type": "user_message",
                "conversation_id": "conv-1",
                "client_message_id": "client-msg-1",
                "content": "hello",
                "client_ts_ms": 123,
            },
            runtime=runtime,
            now_ms=123,
            db=object(),
            handlers=handlers,
            send_error=send_error,
        )

    asyncio.run(run())

    assert len(calls) == 1
    assert calls[0][0] == "user_message"
    assert calls[0][1][1]["content"] == "hello"
    assert calls[0][1][1]["client_message_id"] == "client-msg-1"
    assert calls[0][1][2] is runtime.conversation


def test_route_websocket_event_rejects_invalid_payload():
    websocket = FakeWebSocket()
    runtime = ChatWebSocketRuntime(
        conversation=SimpleNamespace(id="conv-1"),
        chat_provider=object(),
        teacher_provider=object(),
    )
    captured = {}

    async def noop(*args):
        raise AssertionError("invalid payload must not reach a handler")

    handlers = ChatWebSocketHandlers(
        draft_update=noop,
        request_autocomplete=noop,
        user_message=noop,
    )

    async def send_error(_websocket, message, code):
        captured.update(message=message, code=code)

    asyncio.run(route_websocket_event(
        websocket=websocket,
        data={"type": "user_message", "conversation_id": "conv-1", "content": ""},
        runtime=runtime,
        now_ms=123,
        db=object(),
        handlers=handlers,
        send_error=send_error,
    ))

    assert captured == {"message": "Invalid event payload", "code": "INVALID_EVENT"}


def test_route_websocket_event_rejects_conversation_mismatch():
    websocket = FakeWebSocket()
    runtime = ChatWebSocketRuntime(
        conversation=SimpleNamespace(id="conv-1"),
        chat_provider=object(),
        teacher_provider=object(),
    )
    captured = {}

    async def noop(*args):
        raise AssertionError("mismatched conversation must not reach a handler")

    handlers = ChatWebSocketHandlers(
        draft_update=noop,
        request_autocomplete=noop,
        user_message=noop,
    )

    async def send_error(_websocket, message, code):
        captured.update(message=message, code=code)

    asyncio.run(route_websocket_event(
        websocket=websocket,
        data={
            "type": "draft_update",
            "conversation_id": "conv-other",
            "draft_text": "hello",
            "cursor": 5,
            "client_ts_ms": 123,
        },
        runtime=runtime,
        now_ms=123,
        db=object(),
        handlers=handlers,
        send_error=send_error,
    ))

    assert captured == {
        "message": "Event conversation does not match the active websocket",
        "code": "CONVERSATION_MISMATCH",
    }


def test_route_websocket_event_returns_pong():
    websocket = FakeWebSocket()
    runtime = ChatWebSocketRuntime(
        conversation=SimpleNamespace(id="conv-1"),
        chat_provider=object(),
        teacher_provider=object(),
    )

    async def noop(*args):
        return None

    handlers = ChatWebSocketHandlers(
        draft_update=noop,
        request_autocomplete=noop,
        user_message=noop,
    )

    async def send_error(*args, **kwargs):
        raise AssertionError("send_error should not be called for ping")

    async def run():
        await route_websocket_event(
            websocket=websocket,
            data={"type": "ping", "ts": 987},
            runtime=runtime,
            now_ms=123,
            db=object(),
            handlers=handlers,
            send_error=send_error,
        )

    asyncio.run(run())

    assert websocket.sent == [{"type": "pong", "ts": 987}]


def test_route_websocket_event_reports_unknown_event():
    websocket = FakeWebSocket()
    runtime = ChatWebSocketRuntime(
        conversation=SimpleNamespace(id="conv-1"),
        chat_provider=object(),
        teacher_provider=object(),
    )
    captured = {}

    async def noop(*args):
        return None

    handlers = ChatWebSocketHandlers(
        draft_update=noop,
        request_autocomplete=noop,
        user_message=noop,
    )

    async def send_error(_websocket, message, code):
        captured["message"] = message
        captured["code"] = code

    async def run():
        await route_websocket_event(
            websocket=websocket,
            data={"type": "mystery"},
            runtime=runtime,
            now_ms=123,
            db=object(),
            handlers=handlers,
            send_error=send_error,
        )

    asyncio.run(run())

    assert captured == {
        "message": "Unknown event type: mystery",
        "code": "UNKNOWN_EVENT",
    }
