"""Validated import of the licensed English frequency curriculum."""

from __future__ import annotations

from pathlib import Path
import csv
import re

from sqlalchemy.orm import Session

from app.models import Word, WordFrequency


DEFAULT_FREQUENCY_PATH = Path(__file__).resolve().parents[2] / "data" / "en_top_10000.txt"
DEFAULT_NGSL_PATH = Path(__file__).resolve().parents[2] / "data" / "ngsl_1_2_stats.csv"
_WORD_PATTERN = re.compile(r"^[A-Za-z][A-Za-z'-]*$")
_BLOCKED_SUPPLEMENT_WORDS = {
    "aren", "didn", "doesn", "don", "hadn", "hasn", "haven", "isn", "shouldn",
    "wasn", "weren", "won", "wouldn", "ll", "re", "ve",
    "fuck", "fucking", "shit", "bitch", "bastard", "asshole",
}


def load_ngsl_rows(path: Path = DEFAULT_NGSL_PATH) -> list[str]:
    """Load the official lemmatized NGSL 1.2 order."""
    with path.open("r", encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source)
        rows = [str(row["Lemma"]).strip().casefold() for row in reader]
    if len(rows) != 2809 or len(set(rows)) != len(rows):
        raise ValueError("NGSL 1.2 must contain 2809 unique lemmas")
    if any(not _WORD_PATTERN.fullmatch(word) for word in rows):
        raise ValueError("NGSL 1.2 contains an invalid lemma token")
    return rows


def _load_subtitle_rows(path: Path, *, max_rows: int = 10_000) -> list[str]:
    words: list[str] = []
    with path.open("r", encoding="utf-8") as source:
        for line_number, raw_line in enumerate(source, start=1):
            parts = raw_line.strip().split()
            if not parts:
                continue
            if len(parts) < 3:
                raise ValueError(f"Invalid frequency row at line {line_number}")
            rank = int(parts[0])
            if rank != len(words) + 1:
                raise ValueError(f"Frequency ranks must be contiguous: expected {len(words) + 1}, got {rank}")
            words.append(parts[1].casefold())
            if len(words) >= max_rows:
                break
    return words


def build_composite_curriculum(
    *,
    max_rank: int = 10_000,
    ngsl_path: Path = DEFAULT_NGSL_PATH,
    supplement_path: Path = DEFAULT_FREQUENCY_PATH,
) -> list[tuple[int, str, float, bool]]:
    """Prefer NGSL lemmas, then fill broader goals from a cleaned subtitle list."""
    ordered: list[str] = []
    seen: set[str] = set()
    for word in [*load_ngsl_rows(ngsl_path), *_load_subtitle_rows(supplement_path)]:
        if word in seen or not _WORD_PATTERN.fullmatch(word):
            continue
        if word in _BLOCKED_SUPPLEMENT_WORDS and word not in seen:
            continue
        seen.add(word)
        ordered.append(word)
        if len(ordered) >= max_rank:
            break
    if len(ordered) != max_rank:
        raise ValueError(f"Expected {max_rank} composite curriculum rows, found {len(ordered)}")
    denominator = max(1, max_rank - 1)
    return [
        (rank, word, round(1.0 - ((rank - 1) / denominator), 8), True)
        for rank, word in enumerate(ordered, start=1)
    ]


def load_frequency_rows(
    path: Path = DEFAULT_FREQUENCY_PATH,
    *,
    max_rank: int = 10_000,
) -> list[tuple[int, str, float, bool]]:
    """Parse a contiguous rank file and flag corrupt/non-English tokens inactive."""
    if path == DEFAULT_FREQUENCY_PATH:
        return build_composite_curriculum(max_rank=max_rank)
    rows: list[tuple[int, str, float, bool]] = []
    seen_words: set[str] = set()
    with path.open("r", encoding="utf-8") as source:
        for line_number, raw_line in enumerate(source, start=1):
            parts = raw_line.strip().split()
            if not parts:
                continue
            if len(parts) < 3:
                raise ValueError(f"Invalid frequency row at line {line_number}")
            rank = int(parts[0])
            if rank > max_rank:
                break
            expected_rank = len(rows) + 1
            if rank != expected_rank:
                raise ValueError(
                    f"Frequency ranks must be contiguous: expected {expected_rank}, got {rank}"
                )
            word = parts[1].casefold()
            if word in seen_words:
                raise ValueError(f"Duplicate frequency token at rank {rank}: {word!r}")
            frequency_score = float(parts[2])
            if frequency_score < 0:
                raise ValueError(f"Negative frequency score at rank {rank}")
            seen_words.add(word)
            rows.append((rank, word, frequency_score, bool(_WORD_PATTERN.fullmatch(word))))

    if len(rows) != max_rank:
        raise ValueError(f"Expected {max_rank} frequency rows, found {len(rows)}")
    return rows


def seed_frequency_curriculum(
    db: Session,
    *,
    language_code: str = "en",
    path: Path = DEFAULT_FREQUENCY_PATH,
    max_rank: int = 10_000,
) -> dict[str, int]:
    """Idempotently load the rank lexicon and synchronize existing Word rows."""
    rows = load_frequency_rows(path, max_rank=max_rank)
    ngsl_words = set(load_ngsl_rows()) if language_code == "en" and path == DEFAULT_FREQUENCY_PATH else set()
    existing = {
        item.word.casefold(): item
        for item in db.query(WordFrequency).filter(
            WordFrequency.language_code == language_code,
        ).all()
    }
    created = 0
    updated = 0
    rank_by_word = {word: rank for rank, word, _, is_usable in rows if is_usable}
    usable_count = 0
    for rank, word, frequency_score, is_usable in rows:
        usable_count += int(is_usable)
        item = existing.get(word)
        if item is None:
            db.add(WordFrequency(
                word=word,
                language_code=language_code,
                rank=rank,
                frequency_score=frequency_score,
                coverage_pct=None,
                band=WordFrequency.get_band_from_rank(rank),
                is_active=is_usable,
                rank_source="ngsl" if word in ngsl_words else "opensubtitles2016_supplement",
                rank_source_version="1.2" if word in ngsl_words else "2016-clean-v1",
                license_name="CC BY-SA 4.0" if word in ngsl_words else "MIT + OpenSubtitles attribution",
            ))
            created += 1
            continue
        changed = (
            item.rank != rank
            or item.frequency_score != frequency_score
            or item.band != WordFrequency.get_band_from_rank(rank)
            or bool(item.is_active) != is_usable
        )
        item.rank = rank
        item.frequency_score = frequency_score
        item.band = WordFrequency.get_band_from_rank(rank)
        item.is_active = is_usable
        item.rank_source = "ngsl" if word in ngsl_words else "opensubtitles2016_supplement"
        item.rank_source_version = "1.2" if word in ngsl_words else "2016-clean-v1"
        item.license_name = "CC BY-SA 4.0" if word in ngsl_words else "MIT + OpenSubtitles attribution"
        if changed:
            updated += 1

    curriculum_words = {word for _, word, _, _ in rows}
    for word, item in existing.items():
        if word not in curriculum_words and item.is_active:
            item.is_active = False
            updated += 1

    synchronized_words = 0
    for word in db.query(Word).all():
        rank = rank_by_word.get(str(word.lemma or "").casefold())
        if rank is not None and word.frequency_rank != rank:
            word.frequency_rank = rank
            word.difficulty = WordFrequency.get_band_from_rank(rank)
            synchronized_words += 1
    db.flush()
    return {
        "created": created,
        "updated": updated,
        "synchronized_words": synchronized_words,
        "total": len(rows),
        "usable": usable_count,
    }
