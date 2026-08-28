#!/usr/bin/env python3
"""Generate and independently review the versioned everyday English catalog.

The remote model receives only canonical word metadata and candidate sentences.
It is never given tools, attachments, learner data, paths, or file contents.
"""

from __future__ import annotations

import argparse
import asyncio
import fcntl
import hashlib
import json
import os
import sys
import tempfile
from collections import deque
from contextlib import contextmanager
from datetime import date
from pathlib import Path

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.config import Settings
from app.llm.factory import _load_opencode_api_key
from app.llm.opencode_provider import OpenCodeLLMProvider
from app.pedagogy.everyday_content import (
    EVERYDAY_CONTENT_PATH,
    EVERYDAY_CONTENT_V2_PATH,
    EverydayBatch,
    EverydayCatalog,
    EverydayCatalogGenerator,
    build_everyday_catalog_manifest,
    build_generation_messages,
    build_review_messages,
    sentence_template,
    manifest_path_for,
    validate_everyday_batch,
    validate_everyday_catalog,
)
from app.services.frequency_curriculum_service import load_ngsl_rows


MODEL = "muse-spark-1.2-contributor-free"
VARIANTS = 4
MAX_BATCH_ATTEMPTS = 3
BATCH_RETRY_BASE_DELAY_S = 2.0
EDITORIAL_OUTPUT_TOKENS = 16_384
EDITORIAL_TIMEOUT_S = 240
V2_LEXICAL_PATH = Path(__file__).resolve().parents[1] / "data" / "everyday_en_v2_lexical.tsv"


@contextmanager
def exclusive_catalog_lock(output: Path):
    """Prevent two editorial processes from racing the same atomic checkpoint."""
    digest = hashlib.sha256(str(output.resolve()).encode("utf-8")).hexdigest()[:16]
    lock_path = Path(tempfile.gettempdir()) / f"wordbridge-content-{digest}.lock"
    with lock_path.open("a+", encoding="utf-8") as lock_file:
        try:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise RuntimeError(f"Another generator is already writing {output}") from error
        try:
            yield
        finally:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)


def load_canonical_words(target_count: int) -> tuple[list[tuple[str, str]], dict[str, str]]:
    """Return the NGSL order plus versioned metadata, without reading learner data."""
    metadata: dict[str, tuple[str, str]] = {}
    translations: dict[str, str] = {}
    if EVERYDAY_CONTENT_V2_PATH.exists():
        previous = EverydayCatalog.model_validate_json(
            EVERYDAY_CONTENT_V2_PATH.read_text(encoding="utf-8")
        )
        metadata.update({item.word.casefold(): (item.word, item.part_of_speech) for item in previous.words})
    for raw_line in V2_LEXICAL_PATH.read_text(encoding="utf-8").splitlines():
        word, part_of_speech, translation = raw_line.split("\t", 2)
        metadata[word.casefold()] = (word, part_of_speech)
        translations[word.casefold()] = translation
    targets = [metadata.get(word, (word, "unknown")) for word in load_ngsl_rows()[:target_count]]
    return targets, translations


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
                    max_tokens=EDITORIAL_OUTPUT_TOKENS,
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
                    max_tokens=EDITORIAL_OUTPUT_TOKENS,
                )
            )
        except Exception as error:
            last_issues = [f"remote {type(error).__name__}"]
            print(f"Batch request failed on attempt {attempt}: {type(error).__name__}")
            if attempt < MAX_BATCH_ATTEMPTS:
                await asyncio.sleep(BATCH_RETRY_BASE_DELAY_S * (2 ** (attempt - 1)))
            continue
        last_issues = validate_everyday_batch(
            reviewed,
            expected_words=words,
            variants=VARIANTS,
            forbidden_templates=forbidden_templates,
            require_word_translation=True,
        )
        if not last_issues:
            return reviewed
        print(f"Batch validation failed on attempt {attempt}: {'; '.join(last_issues)}")
        if attempt < MAX_BATCH_ATTEMPTS:
            await asyncio.sleep(BATCH_RETRY_BASE_DELAY_S * (2 ** (attempt - 1)))
    raise RuntimeError("Muse did not produce a valid reviewed batch: " + "; ".join(last_issues))


def build_catalog(words) -> EverydayCatalog:
    return EverydayCatalog(
        content_version="everyday-en-v3",
        language="en",
        generated_at=date.today().isoformat(),
        generator=EverydayCatalogGenerator(
            provider="opencode",
            model=MODEL,
            generation_prompt_version="everyday-cloze-generation-v2",
            review_prompt_version="everyday-cloze-review-v2",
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
    artifact_bytes = (
        json.dumps(catalog.model_dump(), ensure_ascii=False, indent=2) + "\n"
    ).encode("utf-8")
    completed_words = {item.word.casefold() for item in catalog.words}
    curriculum_rank_coverage = 0
    for rank, word in enumerate(load_ngsl_rows(), start=1):
        if word.casefold() not in completed_words:
            break
        curriculum_rank_coverage = rank
    manifest = build_everyday_catalog_manifest(
        catalog,
        artifact_name=output.name,
        artifact_bytes=artifact_bytes,
        curriculum_rank_coverage=curriculum_rank_coverage,
    )
    manifest_path = manifest_path_for(output)
    temporary = output.with_suffix(output.suffix + ".tmp")
    temporary_manifest = manifest_path.with_suffix(manifest_path.suffix + ".tmp")
    temporary.write_bytes(artifact_bytes)
    temporary_manifest.write_text(
        json.dumps(manifest.model_dump(), ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    temporary.replace(output)
    temporary_manifest.replace(manifest_path)


def bootstrap_v2_words(translations: dict[str, str]):
    """Preserve reviewed v2 sentences while adding the v3 lexical cue."""
    if not EVERYDAY_CONTENT_V2_PATH.exists():
        return []
    previous = EverydayCatalog.model_validate_json(
        EVERYDAY_CONTENT_V2_PATH.read_text(encoding="utf-8")
    )
    enriched = []
    for item in previous.words:
        translation = translations.get(item.word.casefold())
        if not translation:
            raise RuntimeError(f"Missing trusted word translation for v2 target: {item.word}")
        enriched.append(item.model_copy(update={"word_translation": translation}))
    return enriched


async def run(output: Path, batch_size: int, target_count: int, concurrency: int) -> None:
    runtime = Settings()
    api_key = _load_opencode_api_key(runtime)
    if not api_key:
        raise RuntimeError("OpenCode API key is required via the configured secret or key file")

    words, translations = load_canonical_words(target_count)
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
    else:
        completed.extend(bootstrap_v2_words(translations))
        for item in completed:
            used_templates.update(
                sentence_template(sentence.text, item.word) for sentence in item.sentences
            )

    completed_keys = {item.word.casefold() for item in completed}
    remaining_words = [item for item in words if item[0].casefold() not in completed_keys]
    final_catalog_size = len(completed) + len(remaining_words)
    if completed:
        print(f"Resuming after {len(completed)} validated words")
    provider = OpenCodeLLMProvider(
        api_key,
        tier="zen",
        model=MODEL,
        timeout=max(runtime.CHAT_OPENCODE_TIMEOUT_S, EDITORIAL_TIMEOUT_S),
        fallback_to_mock=False,
        max_output_tokens_cap=EDITORIAL_OUTPUT_TOKENS,
    )
    try:
        pending = deque(
            remaining_words[start : start + batch_size]
            for start in range(0, len(remaining_words), batch_size)
        )
        while pending:
            wave = [pending.popleft() for _ in range(min(concurrency, len(pending)))]
            scheduled_before = len(completed)
            for targets in wave:
                print(
                    f"Generating and reviewing words {scheduled_before + 1}-"
                    f"{scheduled_before + len(targets)} of {final_catalog_size} "
                    f"(covering frequency ranks 1-{target_count})"
                )
                scheduled_before += len(targets)
            forbidden_snapshot = set(used_templates)
            results = await asyncio.gather(
                *(generate_batch(provider, targets, forbidden_snapshot) for targets in wave),
                return_exceptions=True,
            )
            retry_groups: list[list[tuple[str, str]]] = []
            for targets, result in zip(wave, results, strict=True):
                if isinstance(result, BaseException):
                    if len(targets) == 1:
                        raise result
                    midpoint = len(targets) // 2
                    retry_groups.extend((targets[:midpoint], targets[midpoint:]))
                    print(
                        f"Splitting failed batch of {len(targets)} into "
                        f"{midpoint} + {len(targets) - midpoint} words"
                    )
                    continue

                cross_batch_issues = validate_everyday_batch(
                    result,
                    expected_words=targets,
                    variants=VARIANTS,
                    forbidden_templates=used_templates,
                    require_word_translation=True,
                )
                if cross_batch_issues:
                    if len(targets) == 1:
                        raise RuntimeError(
                            "Concurrent catalog validation failed: " + "; ".join(cross_batch_issues)
                        )
                    midpoint = len(targets) // 2
                    retry_groups.extend((targets[:midpoint], targets[midpoint:]))
                    print("Concurrent batches reused a frame; splitting and regenerating")
                    continue

                completed.extend(result.words)
                for item in result.words:
                    used_templates.update(
                        sentence_template(sentence.text, item.word) for sentence in item.sentences
                    )
                write_catalog(output, completed)
            pending.extendleft(reversed(retry_groups))
    finally:
        await provider.close()

    write_catalog(output, completed)
    print(f"Wrote {len(completed)} words and {len(completed) * VARIANTS} sentences to {output}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=EVERYDAY_CONTENT_PATH)
    parser.add_argument("--batch-size", type=int, default=8, choices=range(1, 17))
    parser.add_argument("--concurrency", type=int, default=2, choices=range(1, 5))
    parser.add_argument("--target-count", type=int, default=500, choices=range(1, 2810))
    args = parser.parse_args()
    with exclusive_catalog_lock(args.output):
        asyncio.run(run(args.output, args.batch_size, args.target_count, args.concurrency))


if __name__ == "__main__":
    main()
