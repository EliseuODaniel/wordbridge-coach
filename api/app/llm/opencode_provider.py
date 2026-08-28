"""OpenCode Muse provider using the text-only Responses API contract."""

from __future__ import annotations

import asyncio
import json
import logging
from time import perf_counter
from typing import Any, AsyncGenerator

import httpx
from pydantic import BaseModel, ValidationError

from app.llm.mock_provider import MockLLMProvider
from app.llm.pedagogical_tasks import (
    AutocompletePayload,
    DraftEvaluationPayload,
    TeacherAnalysisPayload,
    build_autocomplete_messages,
    build_micro_eval_messages,
    build_responses_text_format,
    build_teacher_analysis_messages,
    normalize_draft_evaluation,
)
from app.llm.provider_base import LLMProvider
from app.services.runtime_metrics_service import runtime_metrics

logger = logging.getLogger(__name__)

OPENCODE_MODEL_CONTRACTS = {
    "muse-spark-1.2-contributor-free": {
        "tier": "zen",
        "api_style": "responses",
        "url": "https://opencode.ai/zen/v1/responses",
        "supports_structured": True,
    },
    "x-preview-f-free": {
        "tier": "zen",
        "api_style": "chat_completions",
        "url": "https://opencode.ai/zen/v1/chat/completions",
        "supports_structured": False,
    },
    "muse-spark-1.2-contributor": {
        "tier": "go",
        "api_style": "responses",
        "url": "https://opencode.ai/zen/go/v1/responses",
        "supports_structured": True,
    },
}
OPENCODE_DEFAULT_MODELS = {
    "zen": "muse-spark-1.2-contributor-free",
    "go": "muse-spark-1.2-contributor",
}
_ALLOWED_ROLES = {"system", "user", "assistant"}
_MAX_INPUT_CHARS = 50_000
_MIN_CHAT_OUTPUT_TOKENS = 4_096
_MIN_STRUCTURED_OUTPUT_TOKENS = 4_096
_DEFAULT_MAX_OUTPUT_TOKENS = 4_096
_MAX_CONFIGURABLE_OUTPUT_TOKENS = 32_768
_STRUCTURED_MAX_ATTEMPTS = 2
_STREAM_MAX_ATTEMPTS = 2
_DEFAULT_RETRY_DELAY_S = 0.25
_MAX_RETRY_DELAY_S = 5.0
_MAX_CONNECT_TIMEOUT_S = 10.0
_MAX_POOL_TIMEOUT_S = 5.0


class OpenCodeLLMProvider(LLMProvider):
    """Provide Muse chat and pedagogical analysis without tools or file access.

    Requests are restricted to allowlisted OpenCode Zen/Go endpoints and models.
    Only textual chat messages are serialized; the payload cannot contain tools,
    attachments, file references, or arbitrary generation configuration.
    """

    def __init__(
        self,
        api_key: str,
        *,
        tier: str = "zen",
        model: str | None = None,
        timeout: int = 90,
        fallback_to_mock: bool = True,
        max_output_tokens_cap: int = _DEFAULT_MAX_OUTPUT_TOKENS,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        normalized_tier = tier.strip().lower()
        if normalized_tier not in OPENCODE_DEFAULT_MODELS:
            raise ValueError("CHAT_OPENCODE_TIER must be 'zen' or 'go'")

        expected_model = OPENCODE_DEFAULT_MODELS[normalized_tier]
        selected_model = (model or expected_model).strip()
        contract = OPENCODE_MODEL_CONTRACTS.get(selected_model)
        if contract is None or contract["tier"] != normalized_tier:
            raise ValueError(
                f"Model '{selected_model}' is not allowed for OpenCode tier '{normalized_tier}'"
            )

        cleaned_key = api_key.strip()
        if not cleaned_key:
            raise ValueError("OpenCode API key must not be empty")
        if not 1 <= max_output_tokens_cap <= _MAX_CONFIGURABLE_OUTPUT_TOKENS:
            raise ValueError("OpenCode output token cap must be between 1 and 32768")

        self.tier = normalized_tier
        self.model = selected_model
        self.api_style = str(contract["api_style"])
        self.supports_structured = bool(contract["supports_structured"])
        self.responses_url = str(contract["url"])
        self.fallback_to_mock = fallback_to_mock
        self.max_output_tokens_cap = max_output_tokens_cap
        request_timeout = float(timeout)
        self.client = httpx.AsyncClient(
            timeout=httpx.Timeout(
                request_timeout,
                connect=min(request_timeout, _MAX_CONNECT_TIMEOUT_S),
                pool=min(request_timeout, _MAX_POOL_TIMEOUT_S),
            ),
            headers={
                "Authorization": f"Bearer {cleaned_key}",
                "Content-Type": "application/json",
            },
            transport=transport,
        )
        self._mock = MockLLMProvider()
        self._has_fallen_back = False

    @staticmethod
    def _is_retryable_error(error: Exception) -> bool:
        if isinstance(error, httpx.HTTPStatusError):
            status = error.response.status_code
            return status in {408, 429} or status >= 500
        return isinstance(
            error,
            (
                httpx.TimeoutException,
                httpx.NetworkError,
                json.JSONDecodeError,
                ValidationError,
                RuntimeError,
            ),
        )

    @staticmethod
    def _retry_delay(error: Exception, attempt: int) -> float:
        """Honor short Retry-After hints while keeping interactive waits bounded."""
        if isinstance(error, httpx.HTTPStatusError):
            retry_after = error.response.headers.get("retry-after")
            if retry_after:
                try:
                    return min(max(float(retry_after), 0.0), _MAX_RETRY_DELAY_S)
                except ValueError:
                    pass
        return min(_DEFAULT_RETRY_DELAY_S * (2**attempt), _MAX_RETRY_DELAY_S)

    @staticmethod
    def _text_input(messages: list[dict[str, str]]) -> list[dict[str, str]]:
        """Copy only allowlisted role/content fields into the remote payload."""
        sanitized: list[dict[str, str]] = []
        total_chars = 0
        for message in messages:
            role = message.get("role")
            content = message.get("content")
            if role not in _ALLOWED_ROLES or not isinstance(content, str):
                raise ValueError("OpenCode accepts only textual system/user/assistant messages")
            total_chars += len(content)
            if total_chars > _MAX_INPUT_CHARS:
                raise ValueError("OpenCode chat context exceeds the 50000 character limit")
            sanitized.append({"role": role, "content": content})
        return sanitized

    def _base_payload(self, messages: list[dict[str, str]], max_output_tokens: int) -> dict[str, Any]:
        """Build a closed payload contract with server-side storage disabled."""
        bounded_tokens = min(max(max_output_tokens, 1), self.max_output_tokens_cap)
        sanitized_messages = self._text_input(messages)
        if self.api_style == "chat_completions":
            return {
                "model": self.model,
                "messages": sanitized_messages,
                "max_tokens": bounded_tokens,
            }
        return {
            "model": self.model,
            "input": sanitized_messages,
            "max_output_tokens": bounded_tokens,
            "store": False,
        }

    @staticmethod
    def _response_text(response_data: dict[str, Any]) -> str:
        if response_data.get("status") != "completed":
            raise RuntimeError("OpenCode returned an incomplete response")

        parts = [
            content.get("text", "")
            for item in response_data.get("output", [])
            if isinstance(item, dict) and item.get("type") == "message"
            for content in item.get("content", [])
            if isinstance(content, dict) and content.get("type") == "output_text"
        ]
        text = "".join(part for part in parts if isinstance(part, str)).strip()
        if not text:
            raise ValueError("OpenCode returned empty text content")
        return text

    async def _stream_response(
        self,
        messages: list[dict[str, str]],
        max_output_tokens: int,
    ) -> AsyncGenerator[str, None]:
        payload = self._base_payload(messages, max_output_tokens)
        payload["stream"] = True

        started = perf_counter()
        outcome = "failure"
        try:
            async with self.client.stream("POST", self.responses_url, json=payload) as response:
                response.raise_for_status()
                completed = False
                emitted_text = False
                async for line in response.aiter_lines():
                    if not line.startswith("data: "):
                        continue
                    raw_event = line[6:].strip()
                    if not raw_event or raw_event == "[DONE]":
                        continue
                    try:
                        event = json.loads(raw_event)
                    except json.JSONDecodeError:
                        logger.warning("OpenCode returned a malformed SSE event")
                        continue

                    if self.api_style == "chat_completions":
                        choice = (event.get("choices") or [{}])[0]
                        delta = (choice.get("delta") or {}).get("content")
                        if isinstance(delta, str) and delta:
                            emitted_text = True
                            yield delta
                        if choice.get("finish_reason") is not None:
                            completed = True
                    else:
                        event_type = event.get("type")
                        if event_type == "response.output_text.delta":
                            delta = event.get("delta")
                            if isinstance(delta, str) and delta:
                                emitted_text = True
                                yield delta
                        elif event_type == "response.completed":
                            completed = True
                        elif event_type in {"response.failed", "response.incomplete", "error"}:
                            raise RuntimeError(f"OpenCode stream ended with {event_type}")

                if not completed:
                    raise RuntimeError("OpenCode stream ended before response.completed")
                if not emitted_text:
                    raise ValueError("OpenCode stream completed without text")
                outcome = "success"
        finally:
            runtime_metrics.observe_external(
                provider="opencode",
                operation="chat_stream",
                outcome=outcome,
                duration_ms=(perf_counter() - started) * 1000,
            )

    async def chat_stream(
        self,
        messages: list[dict[str, str]],
        system_prompt: str,
        generation_config: dict[str, Any],
    ) -> AsyncGenerator[str, None]:
        request_messages = list(messages)
        if system_prompt and not any(message.get("role") == "system" for message in request_messages):
            request_messages.insert(0, {"role": "system", "content": system_prompt})

        configured_max = generation_config.get("max_tokens", _MIN_CHAT_OUTPUT_TOKENS)
        max_output_tokens = max(
            configured_max if isinstance(configured_max, int) else 0,
            _MIN_CHAT_OUTPUT_TOKENS,
        )
        emitted = False
        last_error: Exception | None = None
        for attempt in range(_STREAM_MAX_ATTEMPTS):
            try:
                async for token in self._stream_response(request_messages, max_output_tokens):
                    emitted = True
                    yield token
                return
            except Exception as error:
                last_error = error
                can_retry = (
                    not emitted
                    and attempt + 1 < _STREAM_MAX_ATTEMPTS
                    and self._is_retryable_error(error)
                )
                if not can_retry:
                    break
                logger.warning(
                    "OpenCode chat stream failed with %s before output; retrying once",
                    type(error).__name__,
                )
                await asyncio.sleep(self._retry_delay(error, attempt))

        assert last_error is not None
        if emitted or not self.fallback_to_mock:
            logger.warning(
                "OpenCode chat stream failed without fallback: %s",
                type(last_error).__name__,
            )
            raise last_error
        if not self._has_fallen_back:
            logger.warning(
                "OpenCode chat stream failed; falling back to mock: %s",
                type(last_error).__name__,
            )
            self._has_fallen_back = True
        async for token in self._mock.chat_stream(
            messages,
            system_prompt,
            generation_config,
        ):
            yield token

    async def request_structured_output(
        self,
        *,
        messages: list[dict[str, str]],
        response_model: type[BaseModel],
        schema_name: str,
        max_tokens: int,
    ) -> dict[str, Any]:
        if not self.supports_structured:
            raise ValueError(f"Model '{self.model}' does not support the teacher JSON contract")
        payload = self._base_payload(
            messages,
            max(max_tokens, _MIN_STRUCTURED_OUTPUT_TOKENS),
        )
        payload.update(
            {
                "stream": False,
                "text": {
                    "format": build_responses_text_format(schema_name, response_model),
                },
            }
        )
        for attempt in range(_STRUCTURED_MAX_ATTEMPTS):
            attempt_started = perf_counter()
            attempt_outcome = "failure"
            retry_delay = _DEFAULT_RETRY_DELAY_S
            try:
                response = await self.client.post(self.responses_url, json=payload)
                response.raise_for_status()
                content = self._response_text(response.json())
                result = response_model.model_validate(json.loads(content)).model_dump()
                attempt_outcome = "success"
                return result
            except Exception as error:
                if (
                    attempt + 1 >= _STRUCTURED_MAX_ATTEMPTS
                    or not self._is_retryable_error(error)
                ):
                    raise
                logger.warning(
                    "OpenCode structured request failed with %s; retrying once",
                    type(error).__name__,
                )
                retry_delay = self._retry_delay(error, attempt)
            finally:
                runtime_metrics.observe_external(
                    provider="opencode",
                    operation="structured_attempt",
                    outcome=attempt_outcome,
                    duration_ms=(perf_counter() - attempt_started) * 1000,
                )
            await asyncio.sleep(retry_delay)

        raise RuntimeError("OpenCode structured request exhausted its retry budget")

    async def micro_eval(
        self,
        context: str,
        lesson_frame: dict[str, Any],
        draft: str,
        student_profile: dict[str, Any],
    ) -> dict[str, Any]:
        try:
            payload = await self.request_structured_output(
                messages=build_micro_eval_messages(
                    context=context,
                    lesson_frame=lesson_frame,
                    draft=draft,
                    student_profile=student_profile,
                ),
                response_model=DraftEvaluationPayload,
                schema_name="draft_evaluation",
                max_tokens=700,
            )
            return normalize_draft_evaluation(payload, draft)
        except Exception as error:
            logger.warning("OpenCode micro_eval failed: %s", type(error).__name__)
            if self.fallback_to_mock:
                return await self._mock.micro_eval(context, lesson_frame, draft, student_profile)
            raise

    async def autocomplete(
        self,
        context: str,
        lesson_frame: dict[str, Any],
        draft: str,
        student_profile: dict[str, Any],
    ) -> dict[str, Any]:
        try:
            return await self.request_structured_output(
                messages=build_autocomplete_messages(
                    context=context,
                    lesson_frame=lesson_frame,
                    draft=draft,
                    student_profile=student_profile,
                ),
                response_model=AutocompletePayload,
                schema_name="autocomplete_hint",
                max_tokens=120,
            )
        except Exception as error:
            logger.warning("OpenCode autocomplete failed: %s", type(error).__name__)
            if self.fallback_to_mock:
                return await self._mock.autocomplete(context, lesson_frame, draft, student_profile)
            raise

    async def generate_teacher_analysis(
        self,
        user_message: str,
        context: str,
        lesson_frame: dict[str, Any],
        student_profile: dict[str, Any],
    ) -> dict[str, Any]:
        try:
            return await self.request_structured_output(
                messages=build_teacher_analysis_messages(
                    user_message=user_message,
                    context=context,
                    lesson_frame=lesson_frame,
                    student_profile=student_profile,
                ),
                response_model=TeacherAnalysisPayload,
                schema_name="teacher_analysis",
                max_tokens=900,
            )
        except Exception as error:
            logger.warning("OpenCode teacher analysis failed: %s", type(error).__name__)
            if self.fallback_to_mock:
                return await self._mock.generate_teacher_analysis(
                    user_message,
                    context,
                    lesson_frame,
                    student_profile,
                )
            raise

    async def close(self) -> None:
        await self.client.aclose()

    async def __aenter__(self) -> "OpenCodeLLMProvider":
        return self

    async def __aexit__(self, exc_type, exc_val, exc_tb) -> None:
        await self.close()
