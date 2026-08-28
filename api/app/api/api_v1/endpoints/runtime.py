"""Local operational diagnostics without learner content."""

from fastapi import APIRouter

from app.services.runtime_metrics_service import runtime_metrics


router = APIRouter()


@router.get("/metrics")
def get_runtime_metrics():
    return runtime_metrics.snapshot()
