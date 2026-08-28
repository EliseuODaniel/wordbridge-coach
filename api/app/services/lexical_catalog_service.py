"""Idempotent projection from legacy exercise words into a lexical catalog."""

from __future__ import annotations

import re
from collections.abc import Iterable

from sqlalchemy.orm import Session

from app.models import LexicalChunk, LexicalEntry, LexicalForm, LexicalSense, Sentence, Word
from app.services.content_quality_service import DELIVERABLE_QUALITY_STATUS_VALUES


LEXICAL_CATALOG_VERSION = "lexical-catalog-v1"
_SPACE_RE = re.compile(r"\s+")


def normalize_lexical_text(value: str) -> str:
    return _SPACE_RE.sub(" ", value.strip().casefold())


def _feature_forms(word: Word) -> Iterable[tuple[str, str, dict]]:
    features = dict(word.features or {})
    candidates: list[tuple[str, str, dict]] = [
        (str(word.lemma or word.text), "canonical", {}),
        (str(word.text), "surface", {}),
    ]
    for key in ("plural", "base_form", "comparative", "superlative"):
        value = features.get(key)
        if isinstance(value, str) and value.strip():
            candidates.append((value, key, {key: True}))
    for key in ("tenses", "forms"):
        values = features.get(key)
        if isinstance(values, list):
            for value in values:
                if isinstance(value, str) and value.strip():
                    candidates.append((value, "inflected", {"source_feature": key}))

    seen: set[str] = set()
    for value, form_type, form_features in candidates:
        normalized = normalize_lexical_text(value)
        if not normalized or normalized in seen:
            continue
        seen.add(normalized)
        yield value.strip(), form_type, form_features


def _feature_chunks(word: Word) -> Iterable[str]:
    features = dict(word.features or {})
    for key in ("chunks", "collocations", "phrases"):
        values = features.get(key)
        if not isinstance(values, list):
            continue
        for value in values:
            if isinstance(value, str) and value.strip():
                yield value.strip()


def synchronize_lexical_catalog(db: Session) -> dict[str, int]:
    """Create stable entry/sense/form rows and link every existing Word."""
    deliverable_word_ids = {
        word_id
        for (word_id,) in (
            db.query(Sentence.word_id)
            .filter(
                Sentence.quality_status.in_(DELIVERABLE_QUALITY_STATUS_VALUES),
                Sentence.text.like("%___%"),
            )
            .distinct()
            .all()
        )
    }
    counters = {"entries_created": 0, "senses_created": 0, "forms_created": 0, "chunks_created": 0, "words_linked": 0}

    for word in db.query(Word).order_by(Word.created_at, Word.id).all():
        normalized_lemma = normalize_lexical_text(str(word.lemma or word.text))
        part_of_speech = normalize_lexical_text(str(word.part_of_speech or "unknown"))
        entry_type = "multiword" if " " in normalized_lemma else "word"
        teachable = word.id in deliverable_word_ids
        entry = (
            db.query(LexicalEntry)
            .filter(
                LexicalEntry.language_id == word.language_id,
                LexicalEntry.normalized_lemma == normalized_lemma,
                LexicalEntry.part_of_speech == part_of_speech,
                LexicalEntry.entry_type == entry_type,
            )
            .first()
        )
        if entry is None:
            entry = LexicalEntry(
                language_id=word.language_id,
                lemma=str(word.lemma or word.text).strip(),
                normalized_lemma=normalized_lemma,
                part_of_speech=part_of_speech,
                entry_type=entry_type,
                frequency_rank=word.frequency_rank,
                content_version=LEXICAL_CATALOG_VERSION,
                source_kind="word_seed",
                is_teachable=teachable,
            )
            db.add(entry)
            db.flush()
            counters["entries_created"] += 1
        else:
            entry.is_teachable = bool(entry.is_teachable or teachable)
            if entry.frequency_rank is None or (word.frequency_rank and word.frequency_rank < entry.frequency_rank):
                entry.frequency_rank = word.frequency_rank

        sense = (
            db.query(LexicalSense)
            .filter(LexicalSense.entry_id == entry.id, LexicalSense.sense_key == "01")
            .first()
        )
        if sense is None:
            features = dict(word.features or {})
            translation = features.get("pt_translation")
            sense = LexicalSense(
                entry_id=entry.id,
                sense_key="01",
                translations_json={"pt": translation} if isinstance(translation, str) and translation.strip() else {},
                content_version=LEXICAL_CATALOG_VERSION,
                quality_status="validated" if teachable else "needs_review",
                is_teachable=teachable,
            )
            db.add(sense)
            db.flush()
            counters["senses_created"] += 1
        else:
            sense.is_teachable = bool(sense.is_teachable or teachable)
            if teachable:
                sense.quality_status = "validated"

        for written_form, form_type, form_features in _feature_forms(word):
            existing_form = (
                db.query(LexicalForm)
                .filter(
                    LexicalForm.entry_id == entry.id,
                    LexicalForm.written_form == written_form,
                )
                .first()
            )
            if existing_form is None:
                db.add(LexicalForm(
                    entry_id=entry.id,
                    written_form=written_form,
                    form_type=form_type,
                    pronunciation=word.pronunciation if form_type == "canonical" else None,
                    features_json=form_features,
                ))
                counters["forms_created"] += 1

        for chunk_text in _feature_chunks(word):
            existing_chunk = (
                db.query(LexicalChunk)
                .filter(LexicalChunk.entry_id == entry.id, LexicalChunk.text == chunk_text)
                .first()
            )
            if existing_chunk is None:
                db.add(LexicalChunk(
                    entry_id=entry.id,
                    text=chunk_text,
                    content_version=LEXICAL_CATALOG_VERSION,
                    quality_status="needs_review",
                ))
                counters["chunks_created"] += 1

        if word.lexical_sense_id != sense.id:
            word.lexical_sense_id = sense.id
            counters["words_linked"] += 1

        # More than one legacy Word may represent the same lemma/POS entry.
        # Flush each projection before the next Word so uniqueness checks also
        # see forms and chunks created earlier in this transaction.
        db.flush()

    return counters
