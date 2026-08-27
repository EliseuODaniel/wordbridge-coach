#!/usr/bin/env python3
"""
Import top 10.000 English words from OpenSubtitles2016 frequency data.

This script reads api/data/en_top_10000.txt (generated from FrequencyWords project)
and populates the word_frequencies table with real English word frequency data.

Dataset: OpenSubtitles2016 (via FrequencyWords by Hermit Dave)
License: MIT (FrequencyWords) + Academic attribution (OpenSubtitles2016)
Format: rank word frequency part_of_speech
"""

import sys
from pathlib import Path

# Add parent directory to path for imports
sys.path.insert(0, str(Path(__file__).parent.parent))

from sqlalchemy.orm import Session
from app.core.database import SessionLocal
from app.services.frequency_curriculum_service import seed_frequency_curriculum


def import_word_frequencies(
    db: Session,
    filepath: str = "/app/data/en_top_10000.txt",
    language_code: str = "en"
):
    """Backward-compatible wrapper around the validated curriculum service."""
    result = seed_frequency_curriculum(
        db,
        language_code=language_code,
        path=Path(filepath),
    )
    db.commit()
    return result["created"] + result["updated"]


def main():
    """Main function"""
    db = SessionLocal()

    try:
        result = seed_frequency_curriculum(db)
        db.commit()
        print(
            "Frequency curriculum ready: "
            f"{result['total']} ranks, {result['created']} created, "
            f"{result['updated']} updated"
        )
    finally:
        db.close()


if __name__ == "__main__":
    main()
