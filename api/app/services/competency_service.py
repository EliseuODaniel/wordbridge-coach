"""Competency mapping, evidence updates, and honest proficiency summaries."""

from __future__ import annotations

from datetime import timedelta
import math

from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.orm import Session

from app.core.time import utc_now
from app.models import (
    LearnerSkillState,
    LearningSkill,
    PedagogicalObservation,
    SentenceSkill,
    SkillPrerequisite,
    UserLexicalState,
)
from app.pedagogy.catalog import (
    CATALOG_VERSION,
    SkillDefinition,
    get_catalog,
    get_catalog_languages,
    get_skill_definition,
    infer_primary_skill,
)


MODEL_VERSION = "beta-evidence-v1"
POLICY_VERSION = "pedagogy-policy-v1"
EVENT_SCHEMA_VERSION = "pedagogy-event-v2"
LEXICAL_MODEL_VERSION = "lexical-evidence-v1"
LEXICAL_DIMENSIONS = ("receptive", "productive", "listening", "speaking")


def ensure_skill(db: Session, definition: SkillDefinition) -> LearningSkill:
    skill = db.query(LearningSkill).filter(LearningSkill.code == definition.code).first()
    if skill is None:
        skill = LearningSkill(code=definition.code)
        db.add(skill)
    skill.language_code = definition.language_code
    skill.name = definition.name
    skill.description = definition.description
    skill.framework = "CEFR"
    skill.framework_level = definition.framework_level
    skill.modality = definition.modality
    skill.parent_code = definition.parent_code
    skill.sequence = definition.sequence
    skill.can_do_descriptor = definition.can_do_descriptor
    skill.concept_tags = list(definition.concept_tags)
    skill.catalog_version = CATALOG_VERSION
    skill.is_active = True
    db.flush()
    return skill


def ensure_catalog(db: Session, language_code: str) -> list[LearningSkill]:
    definitions = get_catalog(language_code)
    skills = [ensure_skill(db, definition) for definition in definitions]
    skill_by_code = {skill.code: skill for skill in skills}
    desired_edges = {
        (definition.code, prerequisite_code)
        for definition in definitions
        for prerequisite_code in definition.prerequisite_codes
    }
    for skill_code, prerequisite_code in sorted(desired_edges):
        skill = skill_by_code[skill_code]
        prerequisite = skill_by_code[prerequisite_code]
        edge = db.query(SkillPrerequisite).filter(
            SkillPrerequisite.skill_id == skill.id,
            SkillPrerequisite.prerequisite_skill_id == prerequisite.id,
        ).first()
        if edge is None:
            db.add(SkillPrerequisite(
                skill_id=skill.id,
                prerequisite_skill_id=prerequisite.id,
                recommended_mastery=0.65,
            ))
    db.flush()
    return skills


def synchronize_competency_catalogs(db: Session) -> dict[str, int]:
    """Persist versioned reference catalogs outside learner request transactions."""
    total_skills = 0
    for language_code in get_catalog_languages():
        total_skills += len(ensure_catalog(db, language_code))
    edge_count = db.query(SkillPrerequisite).count()
    return {"skills": total_skills, "prerequisite_edges": edge_count}


def resolve_card_skill(db: Session, card) -> LearningSkill | None:
    sentence = getattr(card, "sentence", None)
    word = getattr(sentence, "word", None)
    if not sentence or not word:
        return None
    mapping = db.query(SentenceSkill).filter(
        SentenceSkill.sentence_id == sentence.id,
        SentenceSkill.role == "primary",
    ).first()
    if mapping:
        return db.query(LearningSkill).filter(LearningSkill.id == mapping.skill_id).first()

    language = getattr(word, "language", None) or getattr(sentence, "language", None)
    language_code = str(getattr(language, "code", "") or "").casefold()
    if not language_code:
        return None
    explicit_codes = sentence.competency_codes if isinstance(sentence.competency_codes, list) else []
    definition = next(
        (candidate for candidate in get_catalog(language_code) if explicit_codes and candidate.code == explicit_codes[0]),
        None,
    )
    definition = definition or infer_primary_skill(
        language_code=language_code,
        part_of_speech=str(getattr(word, "part_of_speech", "") or ""),
        features=getattr(word, "features", None),
        sentence_text=str(getattr(sentence, "text", "") or ""),
    )
    if definition is None:
        return None
    skill = ensure_skill(db, definition)
    statement = postgresql_insert(SentenceSkill).values(
        sentence_id=sentence.id,
        skill_id=skill.id,
        role="primary",
        weight=1.0,
        mapping_source="explicit_metadata" if explicit_codes else "catalog_heuristic_v1",
    ).on_conflict_do_nothing(constraint="uq_sentence_skill")
    db.execute(statement)
    return skill


def _get_or_create_state(db: Session, user_id, skill_id) -> LearnerSkillState:
    state = db.query(LearnerSkillState).filter(
        LearnerSkillState.user_id == user_id,
        LearnerSkillState.skill_id == skill_id,
    ).first()
    if state:
        return state
    state = LearnerSkillState(user_id=user_id, skill_id=skill_id)
    db.add(state)
    db.flush()
    return state


def scaffold_level(hints_used: int, attempts: int) -> str:
    if hints_used <= 0 and attempts <= 1:
        return "independent"
    if hints_used <= 2 and attempts <= 2:
        return "guided"
    return "high_support"


def update_skill_state(state: LearnerSkillState, *, score: float, was_independent: bool, observed_at=None) -> None:
    """Update an interpretable beta-evidence estimate."""
    now = observed_at or utc_now()
    bounded_score = max(0.0, min(1.0, float(score)))
    state.observation_count = int(state.observation_count or 0) + 1
    state.success_weight = float(state.success_weight or 0.0) + bounded_score
    state.evidence_weight = float(state.evidence_weight or 0.0) + 1.0
    state.mastery_probability = round((1.0 + state.success_weight) / (2.0 + state.evidence_weight), 4)
    state.confidence = round(1.0 - math.exp(-state.evidence_weight / 6.0), 4)
    if was_independent:
        state.independent_attempt_count = int(state.independent_attempt_count or 0) + 1
        if bounded_score >= 0.999:
            state.independent_success_count = int(state.independent_success_count or 0) + 1
    state.independent_success_rate = round(
        state.independent_success_count / max(state.independent_attempt_count, 1),
        4,
    )
    state.last_observed_at = now
    delay = timedelta(days=7 if state.mastery_probability >= 0.85 else 3 if state.mastery_probability >= 0.70 else 1)
    state.next_practice_at = now + delay
    state.model_version = MODEL_VERSION


def update_lexical_state(
    db: Session,
    *,
    user_id,
    lexical_sense_id,
    dimension: str,
    score: float,
    observed_at=None,
) -> UserLexicalState:
    """Update one evidence dimension without implying transfer to the others."""
    if dimension not in LEXICAL_DIMENSIONS:
        raise ValueError(f"Unsupported lexical evidence dimension: {dimension}")
    state = db.query(UserLexicalState).filter(
        UserLexicalState.user_id == user_id,
        UserLexicalState.lexical_sense_id == lexical_sense_id,
    ).first()
    if state is None:
        state = UserLexicalState(user_id=user_id, lexical_sense_id=lexical_sense_id)
        db.add(state)
        db.flush()

    mastery_field = f"{dimension}_mastery"
    count_field = f"{dimension}_evidence_count"
    previous_count = int(getattr(state, count_field) or 0)
    previous_mastery = float(getattr(state, mastery_field) or 0.5)
    bounded_score = max(0.0, min(1.0, float(score)))
    # Recover the beta prior's accumulated success from the stored mean.
    previous_success = max(0.0, (previous_mastery * (2.0 + previous_count)) - 1.0)
    new_count = previous_count + 1
    new_mastery = (1.0 + previous_success + bounded_score) / (2.0 + new_count)
    setattr(state, count_field, new_count)
    setattr(state, mastery_field, round(max(0.0, min(1.0, new_mastery)), 4))
    state.last_observed_at = observed_at or utc_now()
    state.model_version = LEXICAL_MODEL_VERSION
    return state


def _card_lexical_sense_id(card):
    sentence = getattr(card, "sentence", None)
    word = getattr(sentence, "word", None)
    return getattr(word, "lexical_sense_id", None)


def record_card_observation(db: Session, *, user_id, card, answer_data, was_correct: bool) -> PedagogicalObservation:
    mode = str(getattr(answer_data, "mode", "spec4") or "spec4")
    if mode == "listening":
        listening_definition = get_skill_definition("en.listening.everyday_main_idea")
        skill = ensure_skill(db, listening_definition) if listening_definition else None
    else:
        skill = resolve_card_skill(db, card)
    hints = answer_data.effective_hints_used
    attempts = max(1, int(answer_data.attempts or 1))
    independence = hints == 0 and attempts == 1
    score = max(0.35, 1.0 - (0.12 * hints) - (0.15 * (attempts - 1))) if was_correct else 0.0
    task_type = str(getattr(answer_data, "task_type", "gap_recall") or "gap_recall")
    lexical_sense_id = _card_lexical_sense_id(card)
    skill_state = _get_or_create_state(db, user_id, skill.id) if skill else None
    predicted_mastery = float(skill_state.mastery_probability) if skill_state else None
    observation = PedagogicalObservation(
        user_id=user_id,
        skill_id=skill.id if skill else None,
        lexical_sense_id=lexical_sense_id,
        card_id=card.id,
        sentence_id=card.sentence.id,
        session_id=getattr(answer_data, "session_id", None),
        event_type="answer_submitted",
        event_schema_version=EVENT_SCHEMA_VERSION,
        evidence_source="objective_answer",
        mode=mode,
        task_type=task_type,
        modality="listening" if mode == "listening" else "reading_writing",
        was_correct=was_correct,
        score=score,
        hints_used=hints,
        attempts=attempts,
        response_time_ms=answer_data.response_time_ms,
        scaffold_level=scaffold_level(hints, attempts),
        was_independent=independence,
        learner_answer=answer_data.answer,
        policy_version=POLICY_VERSION,
        model_version=MODEL_VERSION,
        metadata_json={
            "answer_validation": "normalized_exact_or_allowed_variant",
            "help_kinds": sorted(set(answer_data.help_kinds)),
            "predicted_mastery_before": predicted_mastery,
            "prediction_kind": "skill_beta_prior",
            "stimulus_plays": int(getattr(answer_data, "stimulus_plays", 0) or 0),
        },
    )
    db.add(observation)
    if skill:
        update_skill_state(
            skill_state,
            score=score,
            was_independent=independence,
        )
    if lexical_sense_id:
        update_lexical_state(
            db,
            user_id=user_id,
            lexical_sense_id=lexical_sense_id,
            dimension="listening" if mode == "listening" else "productive",
            score=score,
        )
    return observation


def record_speech_observation(
    db: Session,
    *,
    user_id,
    card,
    assessment,
    attempt_number: int,
    reference_plays: int,
) -> PedagogicalObservation:
    """Persist privacy-bounded read-aloud evidence and update speaking mastery.

    The recording and transcript are intentionally not stored. Only the score,
    target identifiers, and expected words that need another attempt survive the
    request.
    """
    definition = get_skill_definition("en.speaking.read_aloud_intelligibility")
    skill = ensure_skill(db, definition) if definition else None
    expected_words = max(1, int(assessment.expected_words))
    matched_words = max(0, int(assessment.matched_words))
    extra_penalty = min(len(assessment.extra_words), expected_words) / expected_words * 0.15
    score = max(0.0, min(1.0, (matched_words / expected_words) - extra_penalty))
    independence = attempt_number == 1 and reference_plays == 0
    focus_words = [
        item.expected
        for item in assessment.words
        if item.status != "matched"
    ]
    lexical_sense_id = _card_lexical_sense_id(card)
    skill_state = _get_or_create_state(db, user_id, skill.id) if skill else None
    predicted_mastery = float(skill_state.mastery_probability) if skill_state else None
    observation = PedagogicalObservation(
        user_id=user_id,
        skill_id=skill.id if skill else None,
        lexical_sense_id=lexical_sense_id,
        card_id=card.id,
        sentence_id=card.sentence.id,
        event_type="speech_assessed",
        event_schema_version=EVENT_SCHEMA_VERSION,
        evidence_source="local_asr",
        mode="speaking",
        task_type="read_aloud",
        modality="speaking",
        was_correct=assessment.clarity == "clear",
        score=score,
        hints_used=reference_plays,
        attempts=max(1, attempt_number),
        scaffold_level=scaffold_level(reference_plays, attempt_number),
        was_independent=independence,
        learner_answer=None,
        policy_version="adaptive-policy-v2",
        model_version=MODEL_VERSION,
        metadata_json={
            "evidence_kind": "local_asr_recognition_clarity",
            "focus_words": focus_words,
            "extra_word_count": len(assessment.extra_words),
            "audio_stored": False,
            "transcript_stored": False,
            "pronunciation_claim": False,
            "predicted_mastery_before": predicted_mastery,
            "prediction_kind": "skill_beta_prior",
        },
    )
    db.add(observation)
    if skill:
        update_skill_state(
            skill_state,
            score=score,
            was_independent=independence,
        )
    if lexical_sense_id:
        update_lexical_state(
            db,
            user_id=user_id,
            lexical_sense_id=lexical_sense_id,
            dimension="speaking",
            score=score,
        )
    return observation


def record_chat_formative_observation(
    db: Session,
    *,
    user_id,
    teacher_analysis: dict,
) -> PedagogicalObservation:
    """Persist an LLM-derived coaching signal without upgrading mastery.

    Teacher analysis guides the next tutor move, but it is not objective enough
    to support a proficiency or mastery claim. Consequently no
    ``LearnerSkillState`` is updated here.
    """
    corrections = [
        item for item in (teacher_analysis.get("corrections") or [])
        if isinstance(item, dict)
    ]
    focus_areas = [
        str(item).strip() for item in (teacher_analysis.get("focus_areas") or [])
        if str(item).strip()
    ]
    score = max(0.25, 1.0 - (0.2 * len(corrections)))
    observation = PedagogicalObservation(
        user_id=user_id,
        event_type="chat_teacher_analysis",
        event_schema_version=EVENT_SCHEMA_VERSION,
        evidence_source="llm_formative",
        mode="chat",
        task_type="free_conversation",
        modality="interaction",
        was_correct=None,
        score=score,
        hints_used=0,
        attempts=1,
        scaffold_level="formative",
        was_independent=True,
        learner_answer=None,
        policy_version="adaptive-policy-v2",
        model_version="llm-formative-v1",
        metadata_json={
            "evidence_kind": "llm_formative_signal",
            "supports_mastery_claim": False,
            "correction_count": len(corrections),
            "focus_areas": focus_areas[:3],
        },
    )
    db.add(observation)
    return observation


def build_card_competency_context(db: Session, *, user_id, card) -> dict | None:
    skill = resolve_card_skill(db, card)
    if not skill:
        return None
    state = db.query(LearnerSkillState).filter(
        LearnerSkillState.user_id == user_id,
        LearnerSkillState.skill_id == skill.id,
    ).first()
    lexical_sense_id = _card_lexical_sense_id(card)
    lexical_state = None
    if lexical_sense_id:
        lexical_state = db.query(UserLexicalState).filter(
            UserLexicalState.user_id == user_id,
            UserLexicalState.lexical_sense_id == lexical_sense_id,
        ).first()
    return {
        "code": skill.code,
        "name": skill.name,
        "framework": skill.framework,
        "framework_level": skill.framework_level,
        "modality": skill.modality,
        "can_do_descriptor": skill.can_do_descriptor,
        "mastery_probability": float(state.mastery_probability) if state else 0.5,
        "confidence": float(state.confidence) if state else 0.0,
        "observation_count": int(state.observation_count) if state else 0,
        "proficiency_claim": "instructional_estimate_not_certification",
        "lexical_evidence": {
            "lexical_sense_id": str(lexical_sense_id) if lexical_sense_id else None,
            "receptive_mastery": float(lexical_state.receptive_mastery) if lexical_state else 0.5,
            "receptive_evidence_count": int(lexical_state.receptive_evidence_count) if lexical_state else 0,
            "productive_mastery": float(lexical_state.productive_mastery) if lexical_state else 0.5,
            "productive_evidence_count": int(lexical_state.productive_evidence_count) if lexical_state else 0,
            "listening_mastery": float(lexical_state.listening_mastery) if lexical_state else 0.5,
            "listening_evidence_count": int(lexical_state.listening_evidence_count) if lexical_state else 0,
            "speaking_mastery": float(lexical_state.speaking_mastery) if lexical_state else 0.5,
            "speaking_evidence_count": int(lexical_state.speaking_evidence_count) if lexical_state else 0,
            "claim": "dimension_specific_evidence_not_cross_modal_mastery",
        },
    }


def get_user_competency_profile(db: Session, *, user_id, language_code: str) -> dict:
    skills = ensure_catalog(db, language_code)
    skill_by_id = {skill.id: skill for skill in skills}
    skill_id_by_code = {skill.code: skill.id for skill in skills}
    prerequisites_by_skill: dict = {skill.id: [] for skill in skills}
    for edge in db.query(SkillPrerequisite).filter(
        SkillPrerequisite.skill_id.in_(list(skill_by_id)),
    ).all():
        prerequisite = skill_by_id.get(edge.prerequisite_skill_id)
        if prerequisite:
            prerequisites_by_skill[edge.skill_id].append({
                "code": prerequisite.code,
                "recommended_mastery": float(edge.recommended_mastery),
            })
    state_by_skill = {
        state.skill_id: state for state in db.query(LearnerSkillState).filter(
            LearnerSkillState.user_id == user_id,
            LearnerSkillState.skill_id.in_([skill.id for skill in skills]),
        ).all()
    }
    entries = []
    observed_modalities = set()
    qualified_levels = []
    level_order = {"A1": 1, "A2": 2, "B1": 3, "B2": 4, "C1": 5, "C2": 6}
    for skill in skills:
        state = state_by_skill.get(skill.id)
        count = int(state.observation_count) if state else 0
        mastery = float(state.mastery_probability) if state else 0.5
        if count >= 3:
            observed_modalities.add(skill.modality)
            if mastery >= 0.72:
                qualified_levels.append(skill.framework_level)
        prerequisites = prerequisites_by_skill[skill.id]
        prerequisites_met = all(
            (
                state_by_skill.get(skill_id_by_code[requirement["code"]]) is not None
                and float(
                    state_by_skill[skill_id_by_code[requirement["code"]]].mastery_probability
                ) >= requirement["recommended_mastery"]
            )
            for requirement in prerequisites
        )
        entries.append({
            "code": skill.code,
            "name": skill.name,
            "framework_level": skill.framework_level,
            "modality": skill.modality,
            "parent_code": skill.parent_code,
            "sequence": skill.sequence,
            "prerequisites": prerequisites,
            "prerequisites_met": prerequisites_met,
            "can_do_descriptor": skill.can_do_descriptor,
            "mastery_probability": mastery,
            "confidence": float(state.confidence) if state else 0.0,
            "observation_count": count,
            "independent_success_rate": float(state.independent_success_rate) if state else 0.0,
            "next_practice_at": state.next_practice_at if state else None,
        })
    assessed = [entry for entry in entries if entry["observation_count"] >= 3]
    enough_evidence = bool(len(assessed) >= 4 and len(observed_modalities) >= 2 and qualified_levels)
    return {
        "language_code": language_code,
        "catalog_version": CATALOG_VERSION,
        "instructional_band": max(qualified_levels, key=lambda level: level_order.get(level, 0)) if enough_evidence else None,
        "assessment_basis": "multi_skill_observation" if enough_evidence else "insufficient_cross_skill_evidence",
        "certification_claim": False,
        "skills": entries,
    }
