"""Idempotent persistence for reviewed, versioned course content."""

import re
import uuid

from sqlalchemy.orm import Session

from app.models import Card, Sentence, Word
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
                "source_ref": f"wordbridge:everyday-en-v2:{word_set.word}:{index}",
                "source_title": "WordBridge Everyday English v2",
                "source_author": "OpenCode Muse Spark 1.2 (automated authoring and review)",
                "source_type": SourceType.GENERATED,
                "quality_status": "validated",
                "license_name": None,
                "content_version": catalog.content_version,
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
        if not word:
            continue

        sentence = db.query(Sentence).filter(Sentence.source_ref == item["source_ref"]).first()
        if sentence:
            if scheduler_card_for(word) is None:
                create_scheduler_card(word, sentence)
            continue

        gapped_text, gap_start, gap_end = _create_single_gap(item["text"], item["word"])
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
