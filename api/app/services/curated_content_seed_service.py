"""Idempotent persistence for reviewed, versioned course content."""

import re
import uuid

from sqlalchemy.orm import Session

from app.models import Card, Sentence, Word, WordFrequency
from app.models.sentence import SourceType
from app.pedagogy.curated_content import CURATED_EN_V1
from app.pedagogy.everyday_content import load_everyday_catalog
from app.services.content_quality_service import DELIVERABLE_QUALITY_STATUS_VALUES


def _create_single_gap(sentence: str, word: str) -> tuple[str, int, int]:
    match = re.search(r"\b" + re.escape(word) + r"\b", sentence, re.IGNORECASE)
    if not match:
        raise ValueError(f"Curated target {word!r} is absent from sentence {sentence!r}")
    gap_start = match.start()
    return sentence[:gap_start] + "___" + sentence[match.end():], gap_start, gap_start + 3


def _course_items():
    for index, item in enumerate(CURATED_EN_V1, start=1):
        yield {
            **item,
            "source_ref": f"wordbridge:contemporary-en-v1:{index:03d}",
            "source_title": "WordBridge Contemporary English",
            "source_author": "WordBridge project",
            "source_type": SourceType.MANUAL,
            "quality_status": "approved",
            "license_name": "MIT (project-authored)",
            "content_version": "contemporary-en-v1",
            "word_translation": None,
            "part_of_speech": None,
            "legacy_source_ref": None,
        }

    catalog = load_everyday_catalog()
    for word_set in catalog.words:
        for index, sentence in enumerate(word_set.sentences, start=1):
            yield {
                "word": word_set.word,
                "text": sentence.text,
                "translation": sentence.translation,
                "domain": sentence.domain,
                "cefr": sentence.cefr,
                "skill": "en.lexical.high_frequency",
                "source_ref": f"wordbridge:{catalog.content_version}:{word_set.word}:{index}",
                "source_title": "WordBridge Everyday English v3",
                "source_author": "OpenCode Muse Spark 1.2 (automated authoring and review)",
                "source_type": SourceType.GENERATED,
                "quality_status": "validated",
                "license_name": None,
                "content_version": catalog.content_version,
                "word_translation": word_set.word_translation,
                "part_of_speech": word_set.part_of_speech,
                "legacy_source_ref": f"wordbridge:everyday-en-v2:{word_set.word}:{index}",
            }


def seed_curated_english_content(db: Session, *, language_id, deck) -> tuple[list[Sentence], list[Card]]:
    """Insert versioned English packs and repair missing active cards."""
    created_sentences = []
    created_cards = []
    scheduler_cards = {}

    def scheduler_card_for(word):
        if word.id not in scheduler_cards:
            scheduler_cards[word.id] = (
                db.query(Card)
                .join(Sentence, Card.sentence_id == Sentence.id)
                .filter(
                    Sentence.word_id == word.id,
                    Sentence.quality_status.in_(DELIVERABLE_QUALITY_STATUS_VALUES),
                    Card.is_active == True,
                )
                .order_by(Card.created_at.asc(), Card.id.asc())
                .first()
            )
        return scheduler_cards[word.id]

    def create_scheduler_card(word, sentence):
        card = Card(
            id=uuid.uuid4(),
            sentence_id=sentence.id,
            deck_id=deck.id,
            grammar_hint="",
            difficulty=word.difficulty,
            gap_start=sentence.gap_start,
            gap_end=sentence.gap_end,
            is_active=True,
        )
        db.add(card)
        scheduler_cards[word.id] = card
        created_cards.append(card)

    for item in _course_items():
        word = (
            db.query(Word)
            .filter(
                Word.lemma == item["word"],
                Word.language_id == language_id,
            )
            .order_by(Word.created_at.asc(), Word.id.asc())
            .first()
        )
        if not word and item["part_of_speech"]:
            frequency = db.query(WordFrequency).filter(
                WordFrequency.language_code == "en",
                WordFrequency.word == item["word"].casefold(),
                WordFrequency.is_active == True,
            ).first()
            if frequency:
                word = Word(
                    lemma=item["word"].casefold(),
                    text=item["word"],
                    part_of_speech=item["part_of_speech"],
                    features={"pt_translation": item["word_translation"]},
                    language_id=language_id,
                    frequency_rank=frequency.rank,
                    difficulty=WordFrequency.get_band_from_rank(frequency.rank),
                )
                db.add(word)
                db.flush()
        if not word:
            continue

        if item["word_translation"]:
            features = dict(word.features or {})
            if not str(features.get("pt_translation") or "").strip():
                features["pt_translation"] = item["word_translation"]
                word.features = features

        gapped_text, gap_start, gap_end = _create_single_gap(item["text"], item["word"])
        sentence = db.query(Sentence).filter(Sentence.source_ref == item["source_ref"]).first()
        if sentence is None and item["legacy_source_ref"]:
            sentence = db.query(Sentence).filter(
                Sentence.source_ref == item["legacy_source_ref"],
            ).first()
            if sentence is not None and sentence.text == gapped_text:
                # Version upgrades preserve sentence identity, review history and
                # scheduler links. A content-version rename must not duplicate
                # an unchanged exercise in the learner's rotation.
                sentence.source_ref = item["source_ref"]
                sentence.source_title = item["source_title"]
                sentence.source_author = item["source_author"]
                sentence.source_type = item["source_type"]
                sentence.quality_status = item["quality_status"]
                sentence.content_version = item["content_version"]
                sentence.translation = item["translation"]
                sentence.domain = item["domain"]
                sentence.cefr_level = item["cefr"]
        if sentence:
            if scheduler_card_for(word) is None:
                create_scheduler_card(word, sentence)
            continue

        sentence = Sentence(
            id=uuid.uuid4(),
            text=gapped_text,
            translation=item["translation"],
            word_id=word.id,
            language_id=language_id,
            type="example",
            source_type=item["source_type"],
            difficulty=word.difficulty,
            gap_start=gap_start,
            gap_end=gap_end,
            source_title=item["source_title"],
            source_author=item["source_author"],
            source_ref=item["source_ref"],
            cefr_level=item["cefr"],
            register="neutral",
            domain=item["domain"],
            competency_codes=[item["skill"]],
            grammar_tags=[],
            quality_status=item["quality_status"],
            license_name=item["license_name"],
            content_version=item["content_version"],
            is_contemporary=True,
        )
        db.add(sentence)
        db.flush()
        if scheduler_card_for(word) is None:
            create_scheduler_card(word, sentence)
        created_sentences.append(sentence)

    db.flush()
    return created_sentences, created_cards
