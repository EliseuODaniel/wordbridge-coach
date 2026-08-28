"""Typed API contracts for learner profiles and their onboarding read model."""

from typing import Optional

from pydantic import BaseModel

from app.schemas.learning import PlacementResponse


class UserResponse(BaseModel):
    id: str
    username: str
    language_preference: str
    target_language: str
    word_goal_rank: int
    mode: str
    created_at: str


class CreateUserRequest(BaseModel):
    username: str
    language_preference: str = "pt"
    target_language: str = "en"
    word_goal_rank: int = 100
    mode: str = "spec4"


class UpdateUserRequest(BaseModel):
    username: Optional[str] = None
    language_preference: Optional[str] = None
    target_language: Optional[str] = None
    word_goal_rank: Optional[int] = None
    mode: Optional[str] = None
    reset_learning_history: bool = False


class UserProfileStatsResponse(BaseModel):
    mastered_words: int
    accuracy: int


class UserProfileSummaryResponse(UserResponse):
    stats: UserProfileStatsResponse
    placement: PlacementResponse | None
