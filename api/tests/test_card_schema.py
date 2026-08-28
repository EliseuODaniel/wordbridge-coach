"""Boundary validation for card answer payloads."""

import pytest
from pydantic import ValidationError

from app.schemas.card import AnswerRequest


@pytest.mark.parametrize(
    "payload",
    [
        {"answer": "", "response_time_ms": 100},
        {"answer": "book", "response_time_ms": -1},
        {"answer": "book", "response_time_ms": 3_600_001},
        {"answer": "book", "response_time_ms": 100, "attempts": 0},
        {"answer": "book", "response_time_ms": 100, "hints_used": 21},
    ],
)
def test_answer_request_rejects_unbounded_or_impossible_values(payload):
    with pytest.raises(ValidationError):
        AnswerRequest(**payload)


def test_listening_answer_requires_an_observed_audio_stimulus():
    with pytest.raises(ValidationError):
        AnswerRequest(
            answer="book",
            response_time_ms=100,
            mode="listening",
            task_type="listening_cloze",
        )

    request = AnswerRequest(
        answer="book",
        response_time_ms=100,
        mode="listening",
        task_type="listening_cloze",
        stimulus_plays=1,
    )
    assert request.effective_hints_used == 0
