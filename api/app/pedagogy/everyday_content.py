"""Contracts and deterministic validation for AI-authored everyday cloze content."""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


EVERYDAY_CONTENT_PATH = Path(__file__).resolve().parents[2] / "data" / "everyday_en_v3.json"
EVERYDAY_CONTENT_MANIFEST_PATH = EVERYDAY_CONTENT_PATH.with_suffix(".manifest.json")
EVERYDAY_CONTENT_V2_PATH = Path(__file__).resolve().parents[2] / "data" / "everyday_en_v2.json"
EVERYDAY_DOMAINS = (
    "communication",
    "daily_life",
    "education",
    "food",
    "health",
    "home",
    "services",
    "shopping",
    "social",
    "technology",
    "transport",
    "weather",
    "work",
)
_WORD_RE = re.compile(r"[A-Za-z']+")


class EverydaySentence(BaseModel):
    """One complete sentence before its target is converted into a cloze gap."""

    model_config = ConfigDict(extra="forbid")

    text: str = Field(..., min_length=12, max_length=180)
    translation: str = Field(..., min_length=8, max_length=220)
    domain: Literal[
        "communication",
        "daily_life",
        "education",
        "food",
        "health",
        "home",
        "services",
        "shopping",
        "social",
        "technology",
        "transport",
        "weather",
        "work",
    ]
    cefr: Literal["A1", "A2", "B1"]


class EverydayWordSet(BaseModel):
    """Reviewed variants for one canonical vocabulary item."""

    model_config = ConfigDict(extra="forbid")

    word: str = Field(..., min_length=1, max_length=100)
    part_of_speech: str = Field(..., min_length=2, max_length=30)
    word_translation: str | None = Field(default=None, min_length=1, max_length=120)
    sentences: list[EverydaySentence] = Field(..., min_length=1, max_length=8)


class EverydayBatch(BaseModel):
    """Structured output returned by each generation or review request."""

    model_config = ConfigDict(extra="forbid")

    # Coverage and exact batch size are enforced against the requested targets.
    # The higher schema ceiling also lets the same contract validate checkpoints.
    words: list[EverydayWordSet] = Field(..., min_length=1, max_length=2_810)


class EverydayCatalogGenerator(BaseModel):
    model_config = ConfigDict(extra="forbid")

    provider: Literal["opencode"]
    model: str
    generation_prompt_version: str
    review_prompt_version: str


class EverydayCatalog(BaseModel):
    """Versioned artifact loaded by the idempotent content seed."""

    model_config = ConfigDict(extra="forbid")

    content_version: Literal["everyday-en-v2", "everyday-en-v3"]
    language: Literal["en"]
    generated_at: str
    generator: EverydayCatalogGenerator
    words: list[EverydayWordSet] = Field(..., min_length=1)


class EverydayCatalogManifest(BaseModel):
    """Integrity and provenance receipt stored beside a course-content artifact."""

    model_config = ConfigDict(extra="forbid")

    manifest_version: Literal["wordbridge-content-pack-v1"]
    artifact: str = Field(..., min_length=1)
    sha256: str = Field(..., pattern=r"^[0-9a-f]{64}$")
    content_version: str
    language: str
    generated_at: str
    word_count: int = Field(..., ge=1)
    sentence_count: int = Field(..., ge=1)
    curriculum_rank_coverage: int = Field(..., ge=0)
    generator: EverydayCatalogGenerator
    license_files: list[str] = Field(..., min_length=1)


def manifest_path_for(path: Path) -> Path:
    return path.with_suffix(".manifest.json")


def build_everyday_catalog_manifest(
    catalog: EverydayCatalog,
    *,
    artifact_name: str,
    artifact_bytes: bytes,
    curriculum_rank_coverage: int,
) -> EverydayCatalogManifest:
    return EverydayCatalogManifest(
        manifest_version="wordbridge-content-pack-v1",
        artifact=artifact_name,
        sha256=hashlib.sha256(artifact_bytes).hexdigest(),
        content_version=catalog.content_version,
        language=catalog.language,
        generated_at=catalog.generated_at,
        word_count=len(catalog.words),
        sentence_count=sum(len(item.sentences) for item in catalog.words),
        curriculum_rank_coverage=curriculum_rank_coverage,
        generator=catalog.generator,
        license_files=["NGSL_LICENSE.md"],
    )


def verify_everyday_catalog_manifest(
    catalog: EverydayCatalog,
    *,
    artifact_path: Path,
    artifact_bytes: bytes,
    manifest_path: Path,
) -> EverydayCatalogManifest:
    """Fail closed when a committed content pack and its receipt diverge."""
    manifest = EverydayCatalogManifest.model_validate_json(
        manifest_path.read_text(encoding="utf-8")
    )
    expected_hash = hashlib.sha256(artifact_bytes).hexdigest()
    mismatches = []
    if manifest.artifact != artifact_path.name:
        mismatches.append("artifact filename")
    if manifest.sha256 != expected_hash:
        mismatches.append("sha256")
    if manifest.content_version != catalog.content_version:
        mismatches.append("content_version")
    if manifest.language != catalog.language:
        mismatches.append("language")
    if manifest.generated_at != catalog.generated_at:
        mismatches.append("generated_at")
    if manifest.generator != catalog.generator:
        mismatches.append("generator")
    if manifest.word_count != len(catalog.words):
        mismatches.append("word_count")
    if manifest.sentence_count != sum(len(item.sentences) for item in catalog.words):
        mismatches.append("sentence_count")
    if mismatches:
        raise ValueError(
            "Content pack manifest mismatch: " + ", ".join(mismatches)
        )
    return manifest


def target_pattern(word: str) -> re.Pattern[str]:
    """Match a single target token without accepting a substring of another word."""
    return re.compile(rf"(?<![A-Za-z']){re.escape(word)}(?![A-Za-z'])", re.IGNORECASE)


def sentence_template(text: str, word: str) -> str:
    """Normalize a sentence to detect the same mold reused for different answers."""
    return " ".join(target_pattern(word).sub("<target>", text).casefold().split())


def validate_everyday_word_set(item: EverydayWordSet, *, variants: int) -> list[str]:
    """Return actionable issues; an empty list means the item is seed-safe."""
    issues: list[str] = []
    if len(item.sentences) != variants:
        issues.append(f"{item.word}: expected {variants} sentences, got {len(item.sentences)}")

    seen_texts: set[str] = set()
    seen_templates: set[str] = set()
    for index, sentence in enumerate(item.sentences, start=1):
        label = f"{item.word}[{index}]"
        text = " ".join(sentence.text.split())
        occurrences = list(target_pattern(item.word).finditer(text))
        if len(occurrences) != 1:
            issues.append(f"{label}: target must appear exactly once")
        if "___" in text or "<target>" in text.casefold():
            issues.append(f"{label}: text must contain the target, not a placeholder")
        word_count = len(_WORD_RE.findall(text))
        if not 5 <= word_count <= 16:
            issues.append(f"{label}: expected 5-16 words, got {word_count}")
        if text[-1:] not in {".", "?", "!"}:
            issues.append(f"{label}: sentence needs terminal punctuation")

        normalized = text.casefold()
        template = sentence_template(text, item.word)
        if normalized in seen_texts:
            issues.append(f"{label}: duplicate sentence for target")
        if template in seen_templates:
            issues.append(f"{label}: duplicate template for target")
        seen_texts.add(normalized)
        seen_templates.add(template)
    return issues


def validate_everyday_batch(
    batch: EverydayBatch,
    *,
    expected_words: list[tuple[str, str]],
    variants: int,
    forbidden_templates: set[str] | None = None,
    require_word_translation: bool = False,
) -> list[str]:
    """Validate coverage, exact targets and cross-word template variety."""
    issues: list[str] = []
    expected = {word.casefold(): part_of_speech for word, part_of_speech in expected_words}
    actual = {item.word.casefold(): item for item in batch.words}
    if set(actual) != set(expected):
        missing = sorted(set(expected) - set(actual))
        extra = sorted(set(actual) - set(expected))
        issues.append(f"word coverage mismatch; missing={missing}, extra={extra}")

    seen_templates = set(forbidden_templates or ())
    for key, item in actual.items():
        if (
            key in expected
            and expected[key].casefold() != "unknown"
            and item.part_of_speech.casefold() != expected[key].casefold()
        ):
            issues.append(
                f"{item.word}: expected part_of_speech={expected[key]}, got {item.part_of_speech}"
            )
        if require_word_translation and not str(item.word_translation or "").strip():
            issues.append(f"{item.word}: missing pt-BR word translation")
        issues.extend(validate_everyday_word_set(item, variants=variants))
        for sentence in item.sentences:
            template = sentence_template(sentence.text, item.word)
            if template in seen_templates:
                issues.append(f"{item.word}: template reused elsewhere: {template}")
            seen_templates.add(template)
    return issues


def validate_everyday_catalog(catalog: EverydayCatalog, *, variants: int = 4) -> list[str]:
    expected = [(item.word, item.part_of_speech) for item in catalog.words]
    return validate_everyday_batch(
        EverydayBatch(words=catalog.words),
        expected_words=expected,
        variants=variants,
        require_word_translation=catalog.content_version == "everyday-en-v3",
    )


def load_everyday_catalog(path: Path = EVERYDAY_CONTENT_PATH) -> EverydayCatalog:
    """Load the committed artifact and refuse partially valid course content."""
    artifact_bytes = path.read_bytes()
    catalog = EverydayCatalog.model_validate(json.loads(artifact_bytes))
    issues = validate_everyday_catalog(catalog)
    if issues:
        raise ValueError("Invalid everyday content catalog: " + "; ".join(issues))
    manifest_path = manifest_path_for(path)
    if manifest_path.exists():
        verify_everyday_catalog_manifest(
            catalog,
            artifact_path=path,
            artifact_bytes=artifact_bytes,
            manifest_path=manifest_path,
        )
    elif path.resolve() == EVERYDAY_CONTENT_PATH.resolve():
        raise ValueError(f"Content pack manifest is missing: {manifest_path}")
    return catalog


def build_generation_messages(
    words: list[tuple[str, str]],
    *,
    variants: int,
    forbidden_templates: set[str],
) -> list[dict[str, str]]:
    """Build a text-only authoring request with no learner or filesystem context."""
    targets = [{"word": word, "part_of_speech": pos} for word, pos in words]
    # A bounded sample keeps remote prompts stable as the catalog grows. The
    # deterministic validator still compares against the complete checkpoint.
    forbidden = sorted(forbidden_templates)[-80:]
    return [
        {
            "role": "system",
            "content": (
                "You are an English-language course editor for Brazilian adult beginners. "
                "Create natural, self-contained cloze source sentences grounded in ordinary modern life. "
                "Return only the requested JSON schema. Never use literary, fantastic, violent, political, "
                "medical-advice, brand-specific, or personally identifying scenarios."
            ),
        },
        {
            "role": "user",
            "content": (
                f"For every target below, produce one concise pt-BR word translation and exactly {variants} "
                "different English sentences, each with a natural pt-BR translation. Keep each English "
                "sentence at 5-16 words and CEFR A1-B1. Use the exact target token exactly once. If the "
                "part of speech is 'unknown', choose its most useful common everyday part of speech. Prefer concrete "
                "situations such as home, meals, commuting, shopping, study, work, weather, messages, and "
                "meeting friends. Every sentence must make pragmatic sense by itself. Do not recycle a "
                "sentence frame by merely changing the target word. Use only one of these domains: "
                f"{', '.join(EVERYDAY_DOMAINS)}.\n\nTargets:\n{json.dumps(targets, ensure_ascii=False)}"
                + (
                    "\n\nDo not reuse any of these normalized frames from earlier batches:\n"
                    + json.dumps(forbidden, ensure_ascii=False)
                    if forbidden
                    else ""
                )
            ),
        },
    ]


def build_review_messages(
    batch: EverydayBatch,
    *,
    expected_words: list[tuple[str, str]],
    variants: int,
    forbidden_templates: set[str],
) -> list[dict[str, str]]:
    """Ask a second pass to edit the whole batch, not merely approve itself."""
    return [
        {
            "role": "system",
            "content": (
                "You are the final editor of a beginner English cloze course. Independently inspect every "
                "candidate for grammar, idiomatic usage, pt-BR translation accuracy, everyday plausibility, "
                "answer ambiguity, and structural repetition. Rewrite any weak item. Return the complete "
                "corrected batch using only the requested JSON schema."
            ),
        },
        {
            "role": "user",
            "content": (
                f"Return a concise pt-BR word translation and exactly {variants} strong variants for each of these targets: "
                f"{json.dumps(expected_words, ensure_ascii=False)}. The exact target must occur once in each "
                "English sentence. Keep 5-16 words, CEFR A1-B1, and only ordinary modern daily-life contexts. "
                "Do not reuse frames from this list: "
                f"{json.dumps(sorted(forbidden_templates)[-80:], ensure_ascii=False)}.\n\n"
                f"Candidates to edit:\n{batch.model_dump_json()}"
            ),
        },
    ]
