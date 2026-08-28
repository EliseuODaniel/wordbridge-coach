"""Tests for the reviewed contemporary content importer."""

from app.models import Card, Sentence, WordFrequency
from app.services.curated_content_seed_service import seed_curated_english_content
from app.pedagogy.everyday_content import load_everyday_catalog
from app.services.content_quality_service import DELIVERABLE_QUALITY_STATUS_VALUES
from app.models.sentence import SourceType
from app.services import curated_content_seed_service as seed_service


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
    available_words = {
        word
        for (word,) in db_session.query(WordFrequency.word).filter(
            WordFrequency.language_code == "en",
            WordFrequency.is_active == True,
        ).all()
    }
    expected_generated = sum(
        len(item.sentences) for item in catalog.words if item.word in available_words
    )

    assert sum(sentence.quality_status == "validated" for sentence in first_sentences) == expected_generated
    assert {sentence.content_version for sentence in first_sentences} <= {
        "contemporary-en-v1",
        "everyday-en-v3",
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


def test_curated_seed_promotes_v2_sentence_without_duplicate(
    db_session,
    sample_languages,
    sample_decks,
    sample_words,
):
    word = sample_words["en_book"]
    legacy = Sentence(
        text="I borrowed a ___ from the school library yesterday.",
        translation="Peguei um livro emprestado na biblioteca da escola ontem.",
        word_id=word.id,
        language_id=sample_languages["en"].id,
        type="example",
        source_type=SourceType.GENERATED,
        difficulty=1,
        gap_start=13,
        gap_end=16,
        source_ref="wordbridge:everyday-en-v2:book:1",
        quality_status="validated",
        content_version="everyday-en-v2",
    )
    db_session.add(legacy)
    db_session.flush()

    seed_curated_english_content(
        db_session,
        language_id=sample_languages["en"].id,
        deck=sample_decks["en"],
    )

    promoted = db_session.query(Sentence).filter(
        Sentence.source_ref == "wordbridge:everyday-en-v3:book:1",
    ).all()
    assert len(promoted) == 1
    assert promoted[0].id == legacy.id
    assert promoted[0].content_version == "everyday-en-v3"
    assert db_session.query(Sentence).filter(
        Sentence.source_ref == "wordbridge:everyday-en-v2:book:1",
    ).count() == 0


def test_curated_seed_materializes_words_before_earlier_pack_items(
    db_session,
    sample_languages,
    sample_decks,
    monkeypatch,
):
    db_session.add(
        WordFrequency(
            word="bridge",
            language_code="en",
            rank=742,
            band=1,
            is_active=True,
        )
    )
    db_session.flush()
    shared = {
        "word": "bridge",
        "translation": "A ponte fica perto da estação.",
        "domain": "transport",
        "cefr": "A2",
        "skill": "en.lexical.high_frequency",
        "source_title": "Test pack",
        "source_author": "WordBridge tests",
        "source_type": SourceType.MANUAL,
        "quality_status": "approved",
        "license_name": "MIT",
        "legacy_source_ref": None,
    }
    items = [
        {
            **shared,
            "text": "The bridge is near the station.",
            "source_ref": "wordbridge:test-earlier:bridge:1",
            "content_version": "test-earlier",
            "word_translation": None,
            "part_of_speech": None,
        },
        {
            **shared,
            "text": "We crossed the bridge after lunch.",
            "source_ref": "wordbridge:test-later:bridge:1",
            "content_version": "test-later",
            "word_translation": "ponte",
            "part_of_speech": "noun",
        },
    ]
    monkeypatch.setattr(seed_service, "_course_items", lambda: iter(items))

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

    assert len(first_sentences) == 2
    assert len(first_cards) == 1
    assert second_sentences == []
    assert second_cards == []
