"""Placement and competency endpoints for the local learning domain."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models import Language, User
from app.schemas.learning import (
    CompetencyProfileResponse,
    CalibrationReportResponse,
    CommunicationMissionCatalogResponse,
    PlacementRequest,
    PlacementResponse,
)
from app.services.competency_service import get_user_competency_profile
from app.services.calibration_service import build_calibration_report
from app.services.placement_service import create_placement, latest_placement
from app.pedagogy.communication_missions import MISSION_CATALOG_VERSION, list_communication_missions


router = APIRouter()


@router.get("/missions", response_model=CommunicationMissionCatalogResponse)
def get_missions():
    return {
        "catalog_version": MISSION_CATALOG_VERSION,
        "missions": list_communication_missions(),
    }


def _user_and_language(db: Session, user_id: str) -> tuple[User, str]:
    user = db.query(User).filter(User.id == user_id).first()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    language = db.query(Language).filter(Language.id == user.target_language_id).first()
    return user, str(getattr(language, "code", "en") or "en").casefold()


@router.get("/users/{user_id}/placement", response_model=PlacementResponse | None)
def get_placement(user_id: str, db: Session = Depends(get_db)):
    _user_and_language(db, user_id)
    return latest_placement(db, user_id=user_id)


@router.post("/users/{user_id}/placement", response_model=PlacementResponse)
def post_placement(user_id: str, request: PlacementRequest, db: Session = Depends(get_db)):
    _user_and_language(db, user_id)
    return create_placement(
        db,
        user_id=user_id,
        self_report=request.self_report.model_dump(),
    )


@router.get("/users/{user_id}/competencies", response_model=CompetencyProfileResponse)
def get_competencies(user_id: str, db: Session = Depends(get_db)):
    _, language_code = _user_and_language(db, user_id)
    return get_user_competency_profile(db, user_id=user_id, language_code=language_code)


@router.get("/users/{user_id}/calibration", response_model=CalibrationReportResponse)
def get_calibration(user_id: str, db: Session = Depends(get_db)):
    _user_and_language(db, user_id)
    return build_calibration_report(db, user_id=user_id)
