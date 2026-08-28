"""Pydantic schemas for Card operations"""

from typing import Optional, Dict, Any, List, Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator
from datetime import datetime
import uuid

from app.core.time import utc_now


class Gap(BaseModel):
    """Gap information for fill-in-the-blank"""
    start: int = Field(..., description="Start position of gap")
    end: int = Field(..., description="End position of gap")


class LearningContext(BaseModel):
    """Compact pedagogical context shared across study modes."""

    model_config = ConfigDict(json_schema_extra={
        "example": {
            "mode": "spec4",
            "cefr_level": "A2",
            "support_level": "guided_practice",
            "current_focus": "Use past simple after yesterday",
            "session_goal": "stabilize past-time verbs in short personal sentences",
            "topic": "travel",
            "feedback_language": "Portuguese",
            "why_this_now": "Recognition practice to reinforce the current focus before freer production.",
        }
    })

    mode: str = Field(..., description="Study mode that is consuming the context")
    cefr_level: str = Field(..., description="Current estimated learner level")
    support_level: str = Field(..., description="Current scaffolding level")
    current_focus: str = Field(..., description="Top current pedagogical focus")
    session_goal: str = Field(..., description="Current session objective")
    topic: str = Field(..., description="Recommended topic anchor")
    feedback_language: str = Field(..., description="Language used for explicit feedback")
    why_this_now: str = Field(..., description="Why this card mode is useful right now")
    retention_signal: Optional[str] = Field(
        None,
        description="How stable the learner retention looks right now (fragile|building|stable)",
    )
    review_pressure: Optional[str] = Field(
        None,
        description="Whether the learner is carrying low, medium, or high review pressure",
    )
    difficulty_signal: Optional[str] = Field(
        None,
        description="Whether the current mode should stabilize, stay on target, or stretch difficulty",
    )
    recommended_pace: Optional[str] = Field(
        None,
        description="Suggested pacing for the next turns (stabilize|balance|accelerate)",
    )
    next_mode_hint: Optional[str] = Field(
        None,
        description="Which mode would currently be the best next step if the learner switches",
    )
    adaptive_action: str = Field(
        default="continue_balanced",
        description="Deterministic next action for the current activity",
    )
    mode_evidence_count: int = Field(default=0, ge=0)
    mode_success_rate: Optional[float] = Field(default=None, ge=0, le=1)
    vocabulary_goal_rank: int = Field(default=0, ge=0)
    frequency_lexicon_count: int = Field(default=0, ge=0)
    deliverable_word_count: int = Field(default=0, ge=0)
    independently_recalled_word_count: int = Field(default=0, ge=0)
    retained_word_count: int = Field(default=0, ge=0)
    curriculum_content_status: Literal["ready", "partial", "unavailable"] = "unavailable"
    curriculum_progress_claim: str = "observed_retrieval_not_language_comprehension_percentage"


class CardResponse(BaseModel):
    """Response schema for GET /api/cards/next - EXACT match to specification"""
    model_config = ConfigDict(json_schema_extra={
        "example": {
            "card_id": "550e8400-e29b-41d4-a716-446655440000",
            "word_id": "660e8400-e29b-41d4-a716-446655440000",
            "sentence_id": "770e8400-e29b-41d4-a716-446655440000",
            "word": "book",
            "sentence": "The ___ is on the table.",
            "gap": {"start": 4, "end": 8},
            "sentence_translation": "O livro está na mesa.",
            "grammar_hint": "É um objeto que você lê",
            "memory_stage": "LEARNING",
            "audio_word_url": "/api/tts/word/550e8400-e29b-41d4-a716-446655440000?text=book&lang=en",
            "audio_sentence_url": "/api/tts/sentence/550e8400-e29b-41d4-a716-446655440000?text=The%20book%20is%20on%20the%20table.&lang=en"
        }
    })

    card_id: str = Field(..., description="Unique card identifier")
    word_id: str = Field(..., description="Word ID for insights")
    sentence_id: str = Field(..., description="Sentence ID for variety tracking (Spec4)")
    word: str = Field(..., description="The word being studied")
    sentence: str = Field(..., description="Sentence with gap placeholder")
    gap: Gap = Field(..., description="Gap position information")
    sentence_translation: str = Field(..., description="Translation of complete sentence")
    grammar_hint: str = Field(..., description="Grammar hint for the word")
    memory_stage: str = Field(..., description="SM-2 memory stage")
    is_new: bool = Field(..., description="Whether this is a new word or review")
    audio_word_url: str = Field(..., description="URL for word audio")
    audio_sentence_url: str = Field(..., description="URL for sentence audio")
    sentence_source: Optional[str] = Field(None, description="Source title (e.g., 'Dracula') if from sentence bank")
    learning_context: Optional[LearningContext] = Field(
        None,
        description="Shared pedagogical context that explains why this card is useful now",
    )
    competency: Optional[Dict[str, Any]] = Field(
        None,
        description="Explicit skill and current learner evidence for this item",
    )
    content_context: Dict[str, Any] = Field(
        default_factory=dict,
        description="Provenance, register, quality, and version metadata",
    )
    
class AnswerRequest(BaseModel):
    """Request schema for POST /api/cards/{id}/answer"""
    model_config = ConfigDict(json_schema_extra={
        "example": {
            "answer": "book",
            "response_time_ms": 3200,
            "attempts": 1,
            "hints_used": 0
        }
    })

    answer: str = Field(..., min_length=1, max_length=500, description="User's answer")
    sentence_id: Optional[uuid.UUID] = Field(
        default=None,
        description="Displayed sentence variant; card_id remains the scheduler identity",
    )
    response_time_ms: int = Field(
        ...,
        ge=0,
        le=3_600_000,
        description="Response time in milliseconds, capped at one hour",
    )
    attempts: int = Field(default=1, ge=1, le=20, description="Number of attempts taken")
    hints_used: int = Field(default=0, ge=0, le=20, description="Number of hints used")
    help_kinds: List[
        Literal[
            "length_hint",
            "letter_hint",
            "word_translation",
            "sentence_translation",
            "word_audio",
            "sentence_audio",
            "answer_reveal",
        ]
    ] = Field(
        default_factory=list,
        max_length=7,
        description="Distinct support types exposed before this answer",
    )
    mode: Literal["spec4", "lingvist", "listening"] = Field(
        default="spec4",
        description="Originating study mode for pedagogical evidence",
    )
    task_type: Literal["gap_recall", "cloze_completion", "listening_cloze"] = Field(
        default="gap_recall",
        description="Observable task contract",
    )
    session_id: Optional[uuid.UUID] = Field(
        default=None,
        description="Optional client session identifier for longitudinal analysis",
    )
    stimulus_plays: int = Field(
        default=0,
        ge=0,
        le=20,
        description="Required task stimulus plays; unlike hints, these do not reduce independence.",
    )

    @model_validator(mode="after")
    def validate_listening_stimulus(self) -> "AnswerRequest":
        if self.mode == "listening" and self.stimulus_plays < 1:
            raise ValueError("listening mode requires at least one stimulus play")
        if self.mode == "listening" and self.task_type != "listening_cloze":
            raise ValueError("listening mode requires task_type=listening_cloze")
        return self

    @property
    def effective_hints_used(self) -> int:
        """Keep legacy counters while making every exposed support observable."""
        return max(self.hints_used, len(set(self.help_kinds)))

class AnswerResponse(BaseModel):
    """Response schema for POST /api/cards/{id}/answer - EXACT match to specification"""
    model_config = ConfigDict(json_schema_extra={
        "example": {
            "correct": True,
            "correct_answer": "book",
            "sentence_full": "The book is on the table.",
            "quality": 5,
            "next_review_at": "2024-01-21T10:00:00Z"
        }
    })

    correct: bool = Field(..., description="Whether answer was correct")
    correct_answer: str = Field(..., description="The correct answer")
    sentence_full: str = Field(..., description="Complete sentence with correct answer")
    quality: int = Field(..., description="SM-2 quality score (0-5)")
    next_review_at: datetime = Field(..., description="When to review this card next")
    competency: Optional[Dict[str, Any]] = Field(
        None,
        description="Competency evidence updated by this answer",
    )
    scheduler_shadow: Optional[Dict[str, Any]] = Field(
        None,
        description="FSRS comparison telemetry; SM-2 remains the production scheduler",
    )
    
class ErrorResponse(BaseModel):
    """Standard error response"""
    model_config = ConfigDict(json_schema_extra={
        "example": {
            "error": "card_not_found",
            "message": "Card not found",
            "timestamp": "2024-01-15T10:00:00Z"
        }
    })

    error: str = Field(..., description="Error type")
    message: str = Field(..., description="Human readable message")
    details: Optional[Dict[str, Any]] = Field(None, description="Additional error details")
    timestamp: datetime = Field(default_factory=utc_now, description="Error timestamp")
