"""Tests for the reviewed contemporary content importer."""

from app.models import Card, Sentence
from app.services.curated_content_seed_service import seed_curated_english_content
from app.pedagogy.everyday_content import load_everyday_catalog
from app.services.content_quality_service import DELIVERABLE_QUALITY_STATUS_VALUES


def test_curated_seed_is_idempotent_and_preserves_metadata(
    db_session,
    sample_languages,
    sample_decks,
    sample_words,
):
    first_sentences, first_cards = seed_curated_english_content(
        db_session,
        language_id=sample_languages["en"].id,
        deck=sample_decks["en"],
    )
    db_session.commit()
    second_sentences, second_cards = seed_curated_english_content(
        db_session,
        language_id=sample_languages["en"].id,
        deck=sample_decks["en"],
    )

    assert first_sentences
    assert len(first_cards) <= len(first_sentences)
    assert second_sentences == []
    assert second_cards == []
    catalog = load_everyday_catalog()
    available_words = {word.lemma for word in sample_words.values() if word.language_id == sample_languages["en"].id}
    expected_generated = sum(
        len(item.sentences) for item in catalog.words if item.word in available_words
    )

    assert sum(sentence.quality_status == "validated" for sentence in first_sentences) == expected_generated
    assert {sentence.content_version for sentence in first_sentences} <= {
        "contemporary-en-v1",
        "everyday-en-v2",
    }
    assert all(sentence.text.count("___") == 1 for sentence in first_sentences)
    assert all(sentence.gap_start == sentence.text.index("___") for sentence in first_sentences)
    assert all(sentence.gap_end == sentence.gap_start + 3 for sentence in first_sentences)

    for word in sample_words.values():
        if word.language_id != sample_languages["en"].id or word.lemma not in {
            item.word for item in catalog.words
        }:
            continue
        scheduler_cards = (
            db_session.query(Card)
            .join(Sentence, Card.sentence_id == Sentence.id)
            .filter(
                Sentence.word_id == word.id,
                Sentence.quality_status.in_(DELIVERABLE_QUALITY_STATUS_VALUES),
                Card.is_active == True,
            )
            .count()
        )
        assert scheduler_cards == 1
