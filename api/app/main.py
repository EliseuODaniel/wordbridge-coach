"""WordBridge Coach API - Main FastAPI application."""

from contextlib import asynccontextmanager
import logging
from time import perf_counter

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import uvicorn

from app.api.api_v1.api import api_router
from app.core.config import ensure_runtime_safety, settings, collect_runtime_issues
from app.core.database import SessionLocal
from app.services.competency_service import synchronize_competency_catalogs
from app.services.runtime_metrics_service import runtime_metrics


logger = logging.getLogger(__name__)


def run_startup_checks() -> None:
    """Run lightweight startup configuration checks."""
    if settings.DEBUG:
        for issue in collect_runtime_issues():
            logger.warning("Configuration warning: %s", issue)
        return

    ensure_runtime_safety()
    for issue in collect_runtime_issues():
        logger.warning("Configuration warning: %s", issue)


def synchronize_reference_data() -> None:
    """Persist small versioned catalogs required by read-only learning endpoints."""
    db = SessionLocal()
    try:
        result = synchronize_competency_catalogs(db)
        db.commit()
        logger.info("Pedagogical reference data synchronized: %s", result)
    except Exception:
        db.rollback()
        logger.exception("Pedagogical reference data synchronization failed")
        raise
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Manage application startup and shutdown checks."""
    run_startup_checks()
    synchronize_reference_data()
    logger.info("WordBridge Coach API started")
    try:
        yield
    finally:
        from app.api.api_v1.endpoints.chat import llm_provider

        await llm_provider.close()
        logger.info("WordBridge Coach API stopped")


app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description="WordBridge Coach - Local vocabulary training across cards, cloze and chat coaching",
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
    lifespan=lifespan,
)


@app.middleware("http")
async def collect_privacy_bounded_runtime_metrics(request, call_next):
    started = perf_counter()
    response = None
    status_code = 500
    try:
        response = await call_next(request)
        status_code = response.status_code
        return response
    finally:
        route = request.scope.get("route")
        route_path = getattr(route, "path", "unmatched")
        runtime_metrics.observe_http(
            method=request.method,
            route=route_path,
            status_class=f"{status_code // 100}xx",
            duration_ms=(perf_counter() - started) * 1000,
        )

# Configure CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_HOSTS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include API router
app.include_router(api_router, prefix=settings.API_V1_STR)


@app.get("/health")
async def health_check():
    """Health check endpoint"""
    return {"status": "healthy", "service": "WordBridge Coach API"}


@app.get("/")
async def root():
    """Root endpoint"""
    return {
        "message": "WordBridge Coach API",
        "version": settings.VERSION,
        "docs": "/docs"
    }


if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=8000,
        reload=settings.DEBUG
    )
