import pytest

from app.pedagogy.everyday_content import (
    EVERYDAY_CONTENT_PATH,
    EverydayBatch,
    EverydayCatalog,
    EverydaySentence,
    EverydayWordSet,
    load_everyday_catalog,
    sentence_template,
    validate_everyday_batch,
    validate_everyday_catalog,
)
from app.services import lingvist_autofill_service


def _word_set(word: str, part_of_speech: str, texts: list[str]) -> EverydayWordSet:
    return EverydayWordSet(
        word=word,
        part_of_speech=part_of_speech,
        sentences=[
            EverydaySentence(
                text=text,
                translation=f"Tradução cotidiana {index} para {word}.",
                domain="daily_life",
                cefr="A2",
            )
            for index, text in enumerate(texts, start=1)
        ],
    )


def test_everyday_batch_accepts_distinct_daily_contexts():
    item = _word_set(
        "book",
        "noun",
        [
            "I borrowed a book from the library yesterday.",
            "Her book is beside the coffee cup.",
            "Please bring your book to class tomorrow.",
            "This book explains how to cook simple meals.",
        ],
    )

    issues = validate_everyday_batch(
        EverydayBatch(words=[item]),
        expected_words=[("book", "noun")],
        variants=4,
    )

    assert issues == []


def test_everyday_batch_rejects_missing_target_and_recycled_template():
    book = _word_set(
        "book",
        "noun",
        [
            "I left my book on the kitchen table.",
            "The library closes before dinner tonight.",
            "Please bring your book to class tomorrow.",
            "This book explains how to cook simple meals.",
        ],
    )
    batch = EverydayBatch(words=[book])

    issues = validate_everyday_batch(
        batch,
        expected_words=[("book", "noun")],
        variants=4,
        forbidden_templates={sentence_template("I left my phone on the kitchen table.", "phone")},
    )

    assert any("target must appear exactly once" in issue for issue in issues)
    assert any("template reused elsewhere" in issue for issue in issues)


def test_committed_everyday_catalog_is_complete_and_deterministically_valid():
    catalog = load_everyday_catalog()

    # The catalog is resumable: every checkpoint must preserve the complete v2
    # baseline, while reviewed v3 batches may expand it without changing tests.
    assert len(catalog.words) >= 68
    assert sum(len(item.sentences) for item in catalog.words) == len(catalog.words) * 4
    assert catalog.generator.model == "muse-spark-1.2-contributor-free"
    assert validate_everyday_catalog(catalog) == []


def test_content_pack_manifest_detects_artifact_tampering(tmp_path):
    artifact = tmp_path / EVERYDAY_CONTENT_PATH.name
    manifest = artifact.with_suffix(".manifest.json")
    artifact.write_bytes(EVERYDAY_CONTENT_PATH.read_bytes())
    manifest.write_bytes(EVERYDAY_CONTENT_PATH.with_suffix(".manifest.json").read_bytes())

    assert load_everyday_catalog(artifact).content_version == "everyday-en-v3"

    artifact.write_bytes(artifact.read_bytes() + b"\n")
    with pytest.raises(ValueError, match="manifest mismatch: sha256"):
        load_everyday_catalog(artifact)


def test_catalog_contract_accepts_the_full_supported_curriculum_size():
    catalog = load_everyday_catalog()
    expanded = catalog.model_copy(update={"words": catalog.words * 30})

    assert len(expanded.words) > 100
    assert EverydayCatalog.model_validate(expanded.model_dump()).words


def test_committed_everyday_catalog_has_pt_br_word_translations(monkeypatch):
    catalog = load_everyday_catalog()
    translations_path = EVERYDAY_CONTENT_PATH.parent / "en_pt_word_translations_sample.tsv"
    monkeypatch.setattr(lingvist_autofill_service, "_tsv_translations_cache", None)
    monkeypatch.setattr(lingvist_autofill_service, "_curated_translations_cache", None)

    translations = lingvist_autofill_service.load_curated_translations(
        str(translations_path),
        EVERYDAY_CONTENT_PATH,
    )
    missing = sorted(item.word for item in catalog.words if item.word.casefold() not in translations)

    assert missing == []
