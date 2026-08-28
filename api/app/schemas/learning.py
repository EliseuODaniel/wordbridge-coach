"""Typed contracts for placement and competency read models."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class PlacementSelfReport(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reading: int = Field(..., ge=1, le=5)
    listening: int = Field(..., ge=1, le=5)
    writing: int = Field(..., ge=1, le=5)
    speaking: int = Field(..., ge=1, le=5)


class PlacementRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    self_report: PlacementSelfReport


class PlacementModalityScores(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reading: float = Field(..., ge=0, le=100)
    listening: float = Field(..., ge=0, le=100)
    writing: float = Field(..., ge=0, le=100)
    speaking: float = Field(..., ge=0, le=100)


class PlacementResponse(BaseModel):
    id: str
    user_id: str
    assessment_version: str
    status: Literal["completed"]
    self_report: PlacementSelfReport
    modality_scores: PlacementModalityScores
    provisional_cefr: str
    confidence: float
    objective_evidence_count: int
    evidence_basis: str
    certification_claim: Literal[False] = False
    completed_at: datetime


class SkillPrerequisiteResponse(BaseModel):
    code: str
    recommended_mastery: float


class CompetencySkillResponse(BaseModel):
    code: str
    name: str
    framework_level: str
    modality: str
    parent_code: str | None
    sequence: int
    can_do_descriptor: str
    prerequisites: list[SkillPrerequisiteResponse]
    prerequisites_met: bool
    mastery_probability: float
    confidence: float
    observation_count: int
    independent_success_rate: float
    next_practice_at: datetime | None


class CompetencyProfileResponse(BaseModel):
    language_code: str
    catalog_version: str
    instructional_band: str | None
    assessment_basis: str
    certification_claim: Literal[False]
    skills: list[CompetencySkillResponse]


class CalibrationReportResponse(BaseModel):
    report_version: str
    status: str
    objective_observation_count: int
    prediction_count: int
    brier_score: float | None
    delayed_pair_count: int
    delayed_independent_success_rate: float | None
    independent_average_score: float | None
    supported_average_score: float | None
    support_dependence_gap: float | None
    cross_modal_sense_count: int
    transfer_claim: str
    privacy: str
    minimums: dict[str, int]


class CommunicationMissionResponse(BaseModel):
    id: str
    title: str
    scenario: str
    learner_role: str
    coach_role: str
    mission_type: Literal["interaction", "mediation"]
    cefr_level: str
    target_skill_code: str
    can_do: str
    learning_goal: str
    expected_intent: str
    success_criteria: list[str]
    opening: str


class CommunicationMissionCatalogResponse(BaseModel):
    catalog_version: str
    missions: list[CommunicationMissionResponse]
