"""Contracts for the normalized lexical catalog projection."""

from app.models import LexicalChunk, LexicalEntry, LexicalForm, LexicalSense, Word
from app.services.lexical_catalog_service import synchronize_lexical_catalog


def test_sync_builds_entries_senses_forms_and_teachability(
    db_session,
    sample_words,
    sample_sentences,
):
    book = sample_words["en_book"]
    book.features = {
        "plural": "books",
        "pt_translation": "livro",
        "collocations": ["read a book"],
    }
    db_session.flush()

    result = synchronize_lexical_catalog(db_session)
    entry = db_session.query(LexicalEntry).filter(
        LexicalEntry.language_id == book.language_id,
        LexicalEntry.normalized_lemma == "book",
    ).one()
    sense = db_session.query(LexicalSense).filter(LexicalSense.entry_id == entry.id).one()
    forms = {
        form.written_form
        for form in db_session.query(LexicalForm).filter(LexicalForm.entry_id == entry.id).all()
    }

    assert result["words_linked"] == len(sample_words)
    assert entry.is_teachable is True
    assert sense.is_teachable is True
    assert sense.translations_json == {"pt": "livro"}
    assert forms == {"book", "books"}
    assert db_session.query(LexicalChunk).filter_by(entry_id=entry.id, text="read a book").one()
    assert book.lexical_sense_id == sense.id


def test_sync_is_idempotent_and_keeps_uncovered_entries_unteachable(
    db_session,
    sample_words,
    sample_sentences,
):
    synchronize_lexical_catalog(db_session)
    first_counts = (
        db_session.query(LexicalEntry).count(),
        db_session.query(LexicalSense).count(),
        db_session.query(LexicalForm).count(),
    )

    second = synchronize_lexical_catalog(db_session)
    beautiful = db_session.query(LexicalEntry).filter(
        LexicalEntry.normalized_lemma == "beautiful",
    ).one()

    assert second == {
        "entries_created": 0,
        "senses_created": 0,
        "forms_created": 0,
        "chunks_created": 0,
        "words_linked": 0,
    }
    assert first_counts == (
        db_session.query(LexicalEntry).count(),
        db_session.query(LexicalSense).count(),
        db_session.query(LexicalForm).count(),
    )
    assert beautiful.is_teachable is False


def test_sync_merges_duplicate_legacy_words_into_one_entry(
    db_session,
    sample_languages,
    sample_words,
):
    original = sample_words["fr_livre"]
    duplicate = Word(
        lemma=original.lemma,
        text=original.text,
        part_of_speech=original.part_of_speech,
        features={"plural": "livres"},
        language_id=sample_languages["fr"].id,
        frequency_rank=original.frequency_rank,
        difficulty=original.difficulty,
    )
    db_session.add(duplicate)
    db_session.flush()

    synchronize_lexical_catalog(db_session)
    db_session.refresh(original)
    db_session.refresh(duplicate)

    entry = db_session.query(LexicalEntry).filter(
        LexicalEntry.language_id == sample_languages["fr"].id,
        LexicalEntry.normalized_lemma == "livre",
    ).one()
    assert original.lexical_sense_id == duplicate.lexical_sense_id
    assert {
        form.written_form
        for form in db_session.query(LexicalForm).filter(LexicalForm.entry_id == entry.id).all()
    } == {"livre", "livres"}
