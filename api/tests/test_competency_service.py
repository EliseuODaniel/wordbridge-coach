from types import SimpleNamespace

from app.pedagogy.catalog import infer_primary_skill
from app.models import (
    LearningSkill,
    PedagogicalObservation,
    SentenceSkill,
    SkillPrerequisite,
    UserLexicalState,
)
from app.schemas.card import AnswerRequest
from app.services.competency_service import (
    ensure_catalog,
    record_card_observation,
    resolve_card_skill,
    scaffold_level,
    update_lexical_state,
    update_skill_state,
)
from app.services.lexical_catalog_service import synchronize_lexical_catalog


def test_infer_primary_skill_prefers_explicit_grammar_signal():
    definition = infer_primary_skill(
        language_code="en",
        part_of_speech="verb",
        features={"tense": "past"},
        sentence_text="I ___ there yesterday.",
    )
    assert definition.code == "en.grammar.past_simple"


def test_catalog_builds_hierarchy_and_prerequisite_graph_idempotently(db_session):
    first = ensure_catalog(db_session, "en")
    second = ensure_catalog(db_session, "en")
    by_code = {skill.code: skill for skill in first}

    assert len(second) == len(first)
    assert by_code["en.interaction.topic_exchange"].parent_code == "en.interaction"
    prerequisites = {
        (edge.skill_id, edge.prerequisite_skill_id)
        for edge in db_session.query(SkillPrerequisite).all()
    }
    assert (
        by_code["en.interaction.topic_exchange"].id,
        by_code["en.interaction.questions"].id,
    ) in prerequisites
    assert len(prerequisites) == db_session.query(SkillPrerequisite).count()


def test_sentence_skill_mapping_is_idempotent(db_session, sample_cards):
    card = sample_cards["en_book"]

    first = resolve_card_skill(db_session, card)
    second = resolve_card_skill(db_session, card)
    db_session.flush()

    assert first is not None
    assert second is not None
    assert first.id == second.id
    assert db_session.query(SentenceSkill).filter(
        SentenceSkill.sentence_id == card.sentence_id,
        SentenceSkill.skill_id == first.id,
    ).count() == 1


def test_update_skill_state_discounts_supported_success():
    independent = SimpleNamespace(
        observation_count=0,
        success_weight=0.0,
        evidence_weight=0.0,
        mastery_probability=0.5,
        confidence=0.0,
        independent_success_count=0,
        independent_attempt_count=0,
        independent_success_rate=0.0,
        last_observed_at=None,
        next_practice_at=None,
        model_version="",
    )
    supported = SimpleNamespace(**independent.__dict__)
    update_skill_state(independent, score=1.0, was_independent=True)
    update_skill_state(supported, score=0.55, was_independent=False)
    assert independent.mastery_probability > supported.mastery_probability
    assert independent.independent_success_rate == 1.0
    assert supported.independent_success_rate == 0.0
    assert independent.independent_attempt_count == 1
    assert supported.independent_attempt_count == 0
    assert scaffold_level(0, 1) == "independent"
    assert scaffold_level(3, 3) == "high_support"


def test_lexical_evidence_is_kept_separate_by_dimension(
    db_session,
    test_user,
    sample_words,
    sample_sentences,
):
    synchronize_lexical_catalog(db_session)
    lexical_sense_id = sample_words["en_book"].lexical_sense_id

    update_lexical_state(
        db_session,
        user_id=test_user.id,
        lexical_sense_id=lexical_sense_id,
        dimension="productive",
        score=1.0,
    )
    update_lexical_state(
        db_session,
        user_id=test_user.id,
        lexical_sense_id=lexical_sense_id,
        dimension="speaking",
        score=0.2,
    )
    state = db_session.query(UserLexicalState).one()

    assert state.productive_evidence_count == 1
    assert state.speaking_evidence_count == 1
    assert state.receptive_evidence_count == 0
    assert state.listening_evidence_count == 0
    assert state.productive_mastery > state.speaking_mastery


def test_listening_answer_updates_only_listening_lexical_evidence(
    db_session,
    test_user,
    sample_words,
    sample_sentences,
    sample_cards,
):
    synchronize_lexical_catalog(db_session)
    card = sample_cards["en_book"]
    observation = record_card_observation(
        db_session,
        user_id=test_user.id,
        card=card,
        answer_data=AnswerRequest(
            answer="book",
            response_time_ms=1800,
            mode="listening",
            task_type="listening_cloze",
            stimulus_plays=2,
        ),
        was_correct=True,
    )
    db_session.flush()

    state = db_session.query(UserLexicalState).filter(
        UserLexicalState.user_id == test_user.id,
        UserLexicalState.lexical_sense_id == sample_words["en_book"].lexical_sense_id,
    ).one()
    stored = db_session.query(PedagogicalObservation).filter(
        PedagogicalObservation.id == observation.id,
    ).one()

    assert stored.modality == "listening"
    listening_skill = db_session.query(LearningSkill).filter(
        LearningSkill.id == stored.skill_id,
    ).one()
    assert listening_skill.code == "en.listening.everyday_main_idea"
    assert stored.metadata_json["stimulus_plays"] == 2
    assert state.listening_evidence_count == 1
    assert state.productive_evidence_count == 0
    assert state.speaking_evidence_count == 0
