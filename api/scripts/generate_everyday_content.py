#!/usr/bin/env python3
"""Generate and independently review the versioned everyday English catalog.

The remote model receives only canonical word metadata and candidate sentences.
It is never given tools, attachments, learner data, paths, or file contents.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from datetime import date
from pathlib import Path

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.config import Settings
from app.core.database import SessionLocal
from app.llm.factory import _load_opencode_api_key
from app.llm.opencode_provider import OpenCodeLLMProvider
from app.models import Language, Word
from app.pedagogy.everyday_content import (
    EVERYDAY_CONTENT_PATH,
    EverydayBatch,
    EverydayCatalog,
    EverydayCatalogGenerator,
    build_generation_messages,
    build_review_messages,
    sentence_template,
    validate_everyday_batch,
    validate_everyday_catalog,
)


MODEL = "muse-spark-1.2-contributor-free"
VARIANTS = 4
MAX_BATCH_ATTEMPTS = 3


def load_canonical_words() -> list[tuple[str, str]]:
    """Return each English lemma once, ordered by frequency then spelling."""
    db = SessionLocal()
    try:
        rows = (
            db.query(Word)
            .join(Language, Language.id == Word.language_id)
            .filter(Language.code == "en")
            .order_by(Word.frequency_rank.asc().nullslast(), Word.lemma.asc(), Word.created_at.asc())
            .all()
        )
        unique: dict[str, tuple[str, str]] = {}
        for row in rows:
            key = row.lemma.casefold()
            unique.setdefault(key, (row.lemma, row.part_of_speech))
        if not unique:
            raise RuntimeError("No English vocabulary found; seed the database first")
        return list(unique.values())
    finally:
        db.close()


async def generate_batch(
    provider: OpenCodeLLMProvider,
    words: list[tuple[str, str]],
    forbidden_templates: set[str],
) -> EverydayBatch:
    """Generate, review and locally validate one bounded batch."""
    last_issues: list[str] = []
    for attempt in range(1, MAX_BATCH_ATTEMPTS + 1):
        try:
            generated = EverydayBatch.model_validate(
                await provider.request_structured_output(
                    messages=build_generation_messages(
                        words,
                        variants=VARIANTS,
                        forbidden_templates=forbidden_templates,
                    ),
                    response_model=EverydayBatch,
                    schema_name="everyday_cloze_batch",
                    max_tokens=4096,
                )
            )
            reviewed = EverydayBatch.model_validate(
                await provider.request_structured_output(
                    messages=build_review_messages(
                        generated,
                        expected_words=words,
                        variants=VARIANTS,
                        forbidden_templates=forbidden_templates,
                    ),
                    response_model=EverydayBatch,
                    schema_name="reviewed_everyday_cloze_batch",
                    max_tokens=4096,
                )
            )
        except Exception as error:
            last_issues = [f"remote {type(error).__name__}"]
            print(f"Batch request failed on attempt {attempt}: {type(error).__name__}")
            continue
        last_issues = validate_everyday_batch(
            reviewed,
            expected_words=words,
            variants=VARIANTS,
            forbidden_templates=forbidden_templates,
        )
        if not last_issues:
            return reviewed
        print(f"Batch validation failed on attempt {attempt}: {'; '.join(last_issues)}")
    raise RuntimeError("Muse did not produce a valid reviewed batch: " + "; ".join(last_issues))


def build_catalog(words) -> EverydayCatalog:
    return EverydayCatalog(
        content_version="everyday-en-v2",
        language="en",
        generated_at=date.today().isoformat(),
        generator=EverydayCatalogGenerator(
            provider="opencode",
            model=MODEL,
            generation_prompt_version="everyday-cloze-generation-v1",
            review_prompt_version="everyday-cloze-review-v1",
        ),
        words=words,
    )


def write_catalog(output: Path, words) -> None:
    """Atomically checkpoint reviewed batches so a provider failure is resumable."""
    catalog = build_catalog(words)
    issues = validate_everyday_catalog(catalog, variants=VARIANTS)
    if issues:
        raise RuntimeError("Refusing invalid catalog checkpoint: " + "; ".join(issues))
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = output.with_suffix(output.suffix + ".tmp")
    temporary.write_text(
        json.dumps(catalog.model_dump(), ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    temporary.replace(output)


async def run(output: Path, batch_size: int) -> None:
    runtime = Settings()
    api_key = _load_opencode_api_key(runtime)
    if not api_key:
        raise RuntimeError("OpenCode API key is required via the configured secret or key file")

    words = load_canonical_words()
    completed = []
    used_templates: set[str] = set()
    if output.exists():
        checkpoint = EverydayCatalog.model_validate_json(output.read_text(encoding="utf-8"))
        checkpoint_issues = validate_everyday_catalog(checkpoint, variants=VARIANTS)
        if checkpoint_issues:
            raise RuntimeError("Existing checkpoint is invalid: " + "; ".join(checkpoint_issues))
        completed.extend(checkpoint.words)
        for item in completed:
            used_templates.update(
                sentence_template(sentence.text, item.word) for sentence in item.sentences
            )

    completed_keys = {item.word.casefold() for item in completed}
    remaining_words = [item for item in words if item[0].casefold() not in completed_keys]
    if completed:
        print(f"Resuming after {len(completed)} validated words")
    provider = OpenCodeLLMProvider(
        api_key,
        tier="zen",
        model=MODEL,
        timeout=runtime.CHAT_OPENCODE_TIMEOUT_S,
        fallback_to_mock=False,
    )
    try:
        for start in range(0, len(remaining_words), batch_size):
            targets = remaining_words[start : start + batch_size]
            done_before = len(completed)
            print(
                f"Generating and reviewing words {done_before + 1}-"
                f"{done_before + len(targets)} of {len(words)}"
            )
            batch = await generate_batch(provider, targets, used_templates)
            completed.extend(batch.words)
            for item in batch.words:
                used_templates.update(
                    sentence_template(sentence.text, item.word) for sentence in item.sentences
                )
            write_catalog(output, completed)
    finally:
        await provider.close()

    write_catalog(output, completed)
    print(f"Wrote {len(completed)} words and {len(completed) * VARIANTS} sentences to {output}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=EVERYDAY_CONTENT_PATH)
    parser.add_argument("--batch-size", type=int, default=5, choices=range(1, 9))
    args = parser.parse_args()
    asyncio.run(run(args.output, args.batch_size))


if __name__ == "__main__":
    main()
