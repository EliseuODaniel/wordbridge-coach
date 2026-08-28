#!/usr/bin/env python3
"""Idempotently load the reviewed WordBridge contemporary English pack."""

import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.database import SessionLocal
from app.models import Deck, Language
from app.services.curated_content_seed_service import seed_curated_english_content
from app.services.frequency_curriculum_service import seed_frequency_curriculum
from app.services.lexical_catalog_service import synchronize_lexical_catalog


def main() -> None:
    db = SessionLocal()
    try:
        frequency_result = seed_frequency_curriculum(db)
        language = db.query(Language).filter(Language.code == "en").first()
        if not language:
            raise RuntimeError("English language row is required before curated content can be seeded")
        deck = db.query(Deck).filter(
            Deck.language_id == language.id,
            Deck.is_active == True,
        ).order_by(Deck.created_at.asc()).first()
        if not deck:
            raise RuntimeError("An active English deck is required before curated content can be seeded")

        sentences, cards = seed_curated_english_content(
            db,
            language_id=language.id,
            deck=deck,
        )
        lexical_result = synchronize_lexical_catalog(db)
        db.commit()
        print(
            f"Frequency curriculum ready: {frequency_result['total']} ranks; "
            f"curated content ready: {len(sentences)} sentences and {len(cards)} cards created; "
            f"lexical catalog: {lexical_result}"
        )
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    main()
