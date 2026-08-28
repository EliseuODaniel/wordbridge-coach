"""API v1 router for WordBridge Coach."""

from fastapi import APIRouter

from app.api.api_v1.endpoints import (
    cards,
    chat,
    course_capabilities,
    llm_profiles,
    learning,
    runtime,
    settings,
    speech,
    stats,
    users,
)
from app.api.api_v1.endpoints.analytics import insights

api_router = APIRouter()

# Include cards endpoints
api_router.include_router(
    cards.router,
    prefix="/cards",
    tags=["cards"]
)

# Include stats endpoints
api_router.include_router(
    stats.router,
    prefix="/stats",
    tags=["stats"]
)

# Include settings endpoints
api_router.include_router(
    settings.router,
    prefix="/settings",
    tags=["settings"]
)

# Include users endpoints
api_router.include_router(
    users.router,
    prefix="/users",
    tags=["users"]
)

api_router.include_router(
    course_capabilities.router,
    prefix="/course-capabilities",
    tags=["course-capabilities"],
)

api_router.include_router(
    learning.router,
    prefix="/learning",
    tags=["learning"],
)

api_router.include_router(
    runtime.router,
    prefix="/runtime",
    tags=["runtime"],
)

# Include insights endpoints
api_router.include_router(
    insights.router,
    prefix="/insights",
    tags=["insights"]
)

# Include chat endpoints (Chat Coach mode)
api_router.include_router(
    chat.router,
    prefix="/chat",
    tags=["chat"]
)

# Include LLM profile endpoints
api_router.include_router(
    llm_profiles.router,
    tags=["llm-profiles"]
)

# Include local speech transcription and recognition-clarity endpoints
api_router.include_router(
    speech.router,
    prefix="/speech",
    tags=["speech"],
)
