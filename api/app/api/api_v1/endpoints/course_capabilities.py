"""Public read-only capabilities for locally installed course content."""

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.services.course_capability_service import list_course_capabilities


router = APIRouter()


class GoalCapabilityResponse(BaseModel):
    rank: int
    frequency_lexicon_count: int
    deliverable_word_count: int
    content_gap_count: int
    content_status: str


class LanguageCapabilityResponse(BaseModel):
    code: str
    name: str
    course_available: bool
    frequency_lexicon_count: int
    deliverable_word_count: int
    deliverable_sentence_count: int
    max_deliverable_rank: int | None
    goals: list[GoalCapabilityResponse]


class CourseCapabilitiesResponse(BaseModel):
    schema_version: str
    languages: list[LanguageCapabilityResponse]
    goal_kind: str
    availability_claim: str


@router.get("", response_model=CourseCapabilitiesResponse)
async def get_course_capabilities(db: Session = Depends(get_db)) -> dict:
    return list_course_capabilities(db)
