"""Contract tests for the text-only OpenCode Responses provider."""

import asyncio
import json

import httpx
import pytest

from app.llm.opencode_provider import OpenCodeLLMProvider


def _sse_response(*events: dict) -> httpx.Response:
    body = "".join(f"data: {json.dumps(event)}\n\n" for event in events)
    return httpx.Response(200, text=body, headers={"content-type": "text/event-stream"})


def test_chat_stream_sends_only_allowlisted_conversation_fields():
    captured = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["authorization"] = request.headers.get("authorization")
        captured["payload"] = json.loads(request.content)
        return _sse_response(
            {"type": "response.output_text.delta", "delta": "Hello"},
            {"type": "response.output_text.delta", "delta": "!"},
            {"type": "response.completed"},
        )

    async def run():
        provider = OpenCodeLLMProvider(
            "test-key",
            transport=httpx.MockTransport(handler),
            fallback_to_mock=False,
        )
        try:
            messages = [
                {
                    "role": "user",
                    "content": "Hello",
                    "file_path": "/private/example.txt",
                    "tool_calls": [{"name": "read_file"}],
                }
            ]
            return "".join(
                [
                    token
                    async for token in provider.chat_stream(
                        messages,
                        "You are a language coach.",
                        {
                            "max_tokens": 300,
                            "temperature": 0.5,
                            "tools": [{"name": "read_file"}],
                            "lesson_frame": {"file": "/private/example.txt"},
                        },
                    )
                ]
            )
        finally:
            await provider.close()

    assert asyncio.run(run()) == "Hello!"
    assert captured["url"] == "https://opencode.ai/zen/v1/responses"
    assert captured["authorization"] == "Bearer test-key"
    assert captured["payload"] == {
        "model": "muse-spark-1.2-contributor-free",
        "input": [
            {"role": "system", "content": "You are a language coach."},
            {"role": "user", "content": "Hello"},
        ],
        "max_output_tokens": 4096,
        "store": False,
        "stream": True,
    }


def test_chat_stream_does_not_mix_mock_after_a_partial_remote_response():
    def handler(_request: httpx.Request) -> httpx.Response:
        return _sse_response(
            {"type": "response.output_text.delta", "delta": "Partial"},
            {"type": "response.failed"},
        )

    async def run():
        provider = OpenCodeLLMProvider(
            "test-key",
            transport=httpx.MockTransport(handler),
            fallback_to_mock=True,
        )
        emitted = []
        try:
            with pytest.raises(RuntimeError, match="response.failed"):
                async for token in provider.chat_stream(
                    [{"role": "user", "content": "Hello"}],
                    "",
                    {},
                ):
                    emitted.append(token)
        finally:
            await provider.close()
        return emitted

    assert asyncio.run(run()) == ["Partial"]


def test_chat_stream_retries_once_when_transport_fails_before_output():
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            return httpx.Response(503, request=request)
        return _sse_response(
            {"type": "response.output_text.delta", "delta": "Recovered"},
            {"type": "response.completed"},
        )

    async def run():
        provider = OpenCodeLLMProvider(
            "test-key",
            transport=httpx.MockTransport(handler),
            fallback_to_mock=False,
        )
        try:
            return "".join([
                token
                async for token in provider.chat_stream(
                    [{"role": "user", "content": "Hello"}],
                    "",
                    {},
                )
            ])
        finally:
            await provider.close()

    assert asyncio.run(run()) == "Recovered"
    assert call_count == 2


def test_chat_stream_does_not_retry_non_retryable_http_error():
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(400, request=request)

    async def run():
        provider = OpenCodeLLMProvider(
            "test-key",
            transport=httpx.MockTransport(handler),
            fallback_to_mock=False,
        )
        try:
            with pytest.raises(httpx.HTTPStatusError):
                async for _token in provider.chat_stream(
                    [{"role": "user", "content": "Hello"}],
                    "",
                    {},
                ):
                    pass
        finally:
            await provider.close()

    asyncio.run(run())
    assert call_count == 1


def test_chat_stream_rejects_non_text_message_content():
    async def run():
        provider = OpenCodeLLMProvider("test-key", fallback_to_mock=False)
        try:
            with pytest.raises(ValueError, match="only textual"):
                async for _token in provider.chat_stream(
                    [{"role": "user", "content": {"file": "/etc/passwd"}}],
                    "",
                    {},
                ):
                    pass
        finally:
            await provider.close()

    asyncio.run(run())


def test_teacher_analysis_uses_responses_json_schema_without_tools():
    captured = {}
    structured_output = {
        "rewrite": "I went to school.",
        "corrections": [
            {"mistake": "I go", "fix": "I went", "why": "Use o passado para ontem."}
        ],
        "teacher_summary": "Você comunicou a ideia com clareza.",
        "strengths": ["A mensagem foi compreensível."],
        "focus_areas": ["Passado simples."],
        "next_practice": ["Conte outra ação de ontem."],
        "reflection_question": "Qual verbo indica uma ação passada?",
        "encouragement": "Você já estruturou bem a frase.",
    }

    def handler(request: httpx.Request) -> httpx.Response:
        captured["payload"] = json.loads(request.content)
        return httpx.Response(
            200,
            json={
                "status": "completed",
                "output": [
                    {
                        "type": "message",
                        "content": [
                            {"type": "output_text", "text": json.dumps(structured_output)}
                        ],
                    }
                ],
            },
        )

    async def run():
        provider = OpenCodeLLMProvider(
            "test-key",
            transport=httpx.MockTransport(handler),
            fallback_to_mock=False,
        )
        try:
            return await provider.generate_teacher_analysis(
                user_message="Yesterday I go to school.",
                context="user: Yesterday I go to school.",
                lesson_frame={"topic": "daily life"},
                student_profile={
                    "target_language": "English",
                    "feedback_language": "Portuguese",
                },
            )
        finally:
            await provider.close()

    result = asyncio.run(run())
    assert result == structured_output
    payload = captured["payload"]
    assert set(payload) == {
        "model",
        "input",
        "max_output_tokens",
        "store",
        "stream",
        "text",
    }
    assert payload["max_output_tokens"] == 4096
    assert payload["store"] is False
    assert payload["stream"] is False
    assert payload["text"]["format"]["type"] == "json_schema"
    assert payload["text"]["format"]["name"] == "teacher_analysis"
    assert payload["text"]["format"]["schema"]["additionalProperties"] is False
    assert "tools" not in payload


def test_structured_output_retries_one_incomplete_response():
    call_count = 0
    structured_output = {
        "grammar_score": 72,
        "spelling_score": 98,
        "syntax_score": 80,
        "naturalness_score": 78,
        "lesson_alignment_score": 91,
        "top_issues": [],
        "suggested_next_words": ["to school"],
        "ghost_suggestion": "to school",
        "micro_tip": "Revise o tempo verbal.",
        "self_check_prompt": "Qual tempo combina com ontem?",
        "encouragement": "A ideia está clara.",
        "topic": "daily life",
        "intent": "past experience",
        "rewrite": "I went to school yesterday.",
    }

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            return httpx.Response(200, json={"status": "incomplete", "output": []})
        return httpx.Response(
            200,
            json={
                "status": "completed",
                "output": [
                    {
                        "type": "message",
                        "content": [
                            {"type": "output_text", "text": json.dumps(structured_output)}
                        ],
                    }
                ],
            },
        )

    async def run():
        provider = OpenCodeLLMProvider(
            "test-key",
            transport=httpx.MockTransport(handler),
            fallback_to_mock=False,
        )
        try:
            return await provider.micro_eval(
                context="",
                lesson_frame={},
                draft="I go yesterday.",
                student_profile={
                    "target_language": "English",
                    "feedback_language": "Portuguese",
                },
            )
        finally:
            await provider.close()

    result = asyncio.run(run())
    assert call_count == 2
    assert result["syntax_score"] == 80


def test_provider_restricts_tiers_and_models_to_the_muse_contract():
    with pytest.raises(ValueError, match="must be 'zen' or 'go'"):
        OpenCodeLLMProvider("test-key", tier="other")

    with pytest.raises(ValueError, match="not allowed"):
        OpenCodeLLMProvider("test-key", model="another-model")

    provider = OpenCodeLLMProvider("test-key", tier="go")
    try:
        assert provider.model == "muse-spark-1.2-contributor"
        assert provider.responses_url == "https://opencode.ai/zen/go/v1/responses"
    finally:
        asyncio.run(provider.close())

    with pytest.raises(ValueError, match="output token cap"):
        OpenCodeLLMProvider("test-key", max_output_tokens_cap=40_000)


def test_editorial_output_cap_is_explicit_and_does_not_change_runtime_default():
    runtime_provider = OpenCodeLLMProvider("test-key")
    editorial_provider = OpenCodeLLMProvider("test-key", max_output_tokens_cap=16_384)
    try:
        messages = [{"role": "user", "content": "Generate reviewed course content."}]
        assert runtime_provider._base_payload(messages, 16_384)["max_output_tokens"] == 4_096
        assert editorial_provider._base_payload(messages, 16_384)["max_output_tokens"] == 16_384
    finally:
        asyncio.run(runtime_provider.close())
        asyncio.run(editorial_provider.close())


def test_ox_alpha_stream_uses_chat_completions_without_tools_or_files():
    captured = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["payload"] = json.loads(request.content)
        return _sse_response(
            {"choices": [{"delta": {"content": "Fast"}, "finish_reason": None}]},
            {"choices": [{"delta": {"content": " reply"}, "finish_reason": "stop"}]},
        )

    async def run():
        provider = OpenCodeLLMProvider(
            "test-key",
            model="x-preview-f-free",
            transport=httpx.MockTransport(handler),
            fallback_to_mock=False,
        )
        try:
            return "".join([
                token
                async for token in provider.chat_stream(
                    [{"role": "user", "content": "Hello", "file": "/private"}],
                    "Tutor",
                    {"tools": [{"name": "read_file"}]},
                )
            ])
        finally:
            await provider.close()

    assert asyncio.run(run()) == "Fast reply"
    assert captured["url"] == "https://opencode.ai/zen/v1/chat/completions"
    assert captured["payload"] == {
        "model": "x-preview-f-free",
        "messages": [
            {"role": "system", "content": "Tutor"},
            {"role": "user", "content": "Hello"},
        ],
        "max_tokens": 4096,
        "stream": True,
    }


def test_ox_alpha_is_rejected_for_structured_teacher_analysis():
    async def run():
        provider = OpenCodeLLMProvider(
            "test-key",
            model="x-preview-f-free",
            fallback_to_mock=False,
        )
        try:
            with pytest.raises(ValueError, match="does not support the teacher JSON contract"):
                await provider.generate_teacher_analysis("Hello", "", {}, {})
        finally:
            await provider.close()

    asyncio.run(run())
