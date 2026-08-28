"""Versioned instructional competency catalog for adult English learners."""

from __future__ import annotations

from dataclasses import dataclass


CATALOG_VERSION = "en-core-v2"


@dataclass(frozen=True)
class SkillDefinition:
    code: str
    language_code: str
    name: str
    description: str
    framework_level: str
    modality: str
    can_do_descriptor: str
    concept_tags: tuple[str, ...]
    parent_code: str | None = None
    prerequisite_codes: tuple[str, ...] = ()
    sequence: int = 0


ENGLISH_CORE_SKILLS = (
    SkillDefinition(
        "en.communication", "en", "Communicative competence",
        "Integrated ability to understand, express, interact and mediate meaning.",
        "A1", "integrated",
        "Can mobilize developing language resources to accomplish familiar real-life purposes.",
        ("root", "communication"), sequence=0,
    ),
    SkillDefinition(
        "en.reception", "en", "Reception",
        "Understand meaning through reading and listening.",
        "A1", "reception",
        "Can identify relevant meaning in short, supported everyday input.",
        ("branch", "reception"), parent_code="en.communication", sequence=10,
    ),
    SkillDefinition(
        "en.production", "en", "Production",
        "Express meaning through speech and writing.",
        "A1", "production",
        "Can produce short, supported utterances about familiar needs and experiences.",
        ("branch", "production"), parent_code="en.communication", sequence=20,
    ),
    SkillDefinition(
        "en.interaction", "en", "Interaction",
        "Co-construct meaning in spoken or written exchange.",
        "A1", "interaction",
        "Can participate in short exchanges with repetition or support when needed.",
        ("branch", "interaction"), parent_code="en.communication", sequence=30,
    ),
    SkillDefinition(
        "en.mediation", "en", "Mediation",
        "Relay, clarify or summarize meaning for another person.",
        "A2", "mediation",
        "Can pass on the main point of simple, predictable information.",
        ("branch", "mediation"), parent_code="en.communication", sequence=40,
    ),
    SkillDefinition(
        "en.lexical.high_frequency", "en", "High-frequency vocabulary in context",
        "Recognize and retrieve common words inside short meaningful utterances.",
        "A1", "reading_writing",
        "Can understand and use familiar everyday words in short contextualized sentences.",
        ("vocabulary", "retrieval", "context"),
        parent_code="en.reception", sequence=11,
    ),
    SkillDefinition(
        "en.grammar.articles", "en", "Articles in noun phrases",
        "Choose a, an, the, or no article in common concrete contexts.",
        "A1", "reading_writing",
        "Can form simple noun phrases for familiar people, places, and objects.",
        ("grammar", "articles", "noun_phrase"),
        parent_code="en.production", prerequisite_codes=("en.lexical.high_frequency",), sequence=21,
    ),
    SkillDefinition(
        "en.grammar.prepositions", "en", "Basic prepositions",
        "Use frequent prepositions for location, time, and movement.",
        "A1", "reading_writing",
        "Can describe basic location, time, and movement with familiar expressions.",
        ("grammar", "prepositions", "location", "movement"),
        parent_code="en.production", prerequisite_codes=("en.lexical.high_frequency",), sequence=22,
    ),
    SkillDefinition(
        "en.grammar.present_simple", "en", "Present simple",
        "Describe routines, states, and repeated actions with basic agreement.",
        "A1", "reading_writing",
        "Can give simple information about routines and everyday facts.",
        ("grammar", "verb", "present_simple"),
        parent_code="en.production", prerequisite_codes=("en.lexical.high_frequency",), sequence=23,
    ),
    SkillDefinition(
        "en.interaction.questions", "en", "Everyday questions",
        "Form and understand common questions and short answers.",
        "A2", "interaction",
        "Can ask and answer straightforward questions about familiar matters.",
        ("interaction", "questions", "auxiliaries"),
        parent_code="en.interaction", prerequisite_codes=("en.grammar.present_simple",), sequence=31,
    ),
    SkillDefinition(
        "en.grammar.past_simple", "en", "Past-time reference",
        "Refer to completed past events using common regular and irregular forms.",
        "A2", "reading_writing",
        "Can describe in simple terms a past event or personal experience.",
        ("grammar", "verb", "past_simple"),
        parent_code="en.production", prerequisite_codes=("en.grammar.present_simple",), sequence=24,
    ),
    SkillDefinition(
        "en.lexical.collocations", "en", "Common collocations",
        "Retrieve common multiword units rather than translating isolated words.",
        "A2", "reading_writing",
        "Can use common phrases and lexical combinations in routine situations.",
        ("vocabulary", "collocation", "chunks"),
        parent_code="en.production", prerequisite_codes=("en.lexical.high_frequency",), sequence=25,
    ),
    SkillDefinition(
        "en.writing.connected_sentences", "en", "Connected sentences",
        "Connect short clauses to explain or narrate with basic cohesion.",
        "B1", "writing",
        "Can write connected text on familiar topics and personal experiences.",
        ("writing", "cohesion", "sentence_connection"),
        parent_code="en.production",
        prerequisite_codes=("en.grammar.present_simple", "en.grammar.past_simple"),
        sequence=26,
    ),
    SkillDefinition(
        "en.speaking.read_aloud_intelligibility", "en", "Read-aloud intelligibility",
        "Produce a practiced sentence clearly enough for robust transcription.",
        "A1", "speaking",
        "Can pronounce a limited repertoire of familiar words and phrases intelligibly.",
        ("speaking", "intelligibility", "read_aloud"),
        parent_code="en.production", prerequisite_codes=("en.lexical.high_frequency",), sequence=27,
    ),
    SkillDefinition(
        "en.listening.everyday_main_idea", "en", "Everyday listening",
        "Identify the main idea and key details in short, clear everyday speech.",
        "A2", "listening",
        "Can understand enough to meet concrete needs when speech is clear and slow.",
        ("listening", "main_idea", "details"),
        parent_code="en.reception", prerequisite_codes=("en.lexical.high_frequency",), sequence=12,
    ),
    SkillDefinition(
        "en.speaking.short_turns", "en", "Short spoken turns",
        "Produce short spontaneous turns about familiar topics.",
        "A2", "speaking",
        "Can give a simple description or account in a short series of phrases.",
        ("speaking", "spontaneous", "familiar_topics"),
        parent_code="en.production",
        prerequisite_codes=("en.speaking.read_aloud_intelligibility", "en.grammar.present_simple"),
        sequence=28,
    ),
    SkillDefinition(
        "en.interaction.topic_exchange", "en", "Sustained familiar exchange",
        "Respond substantively and add a relevant follow-up in a familiar conversation.",
        "B1", "interaction",
        "Can enter unprepared into conversation on familiar topics and exchange relevant detail.",
        ("interaction", "conversation", "follow_up"),
        parent_code="en.interaction",
        prerequisite_codes=("en.interaction.questions", "en.speaking.short_turns"),
        sequence=32,
    ),
    SkillDefinition(
        "en.mediation.relay_main_point", "en", "Relay the main point",
        "Restate the important point of short everyday information for another person.",
        "A2", "mediation",
        "Can convey the main point involved in short, simple texts on everyday subjects.",
        ("mediation", "summary", "relay"),
        parent_code="en.mediation",
        prerequisite_codes=("en.listening.everyday_main_idea", "en.writing.connected_sentences"),
        sequence=41,
    ),
)

CATALOGS = {"en": ENGLISH_CORE_SKILLS}


def get_catalog(language_code: str) -> tuple[SkillDefinition, ...]:
    return CATALOGS.get(language_code.casefold(), ())


def get_catalog_languages() -> tuple[str, ...]:
    return tuple(sorted(CATALOGS))


def get_skill_definition(code: str) -> SkillDefinition | None:
    return next(
        (definition for catalog in CATALOGS.values() for definition in catalog if definition.code == code),
        None,
    )


def infer_primary_skill(*, language_code: str, part_of_speech: str, features: dict | None, sentence_text: str) -> SkillDefinition | None:
    """Map legacy content to one primary skill conservatively."""
    if language_code != "en":
        return None
    features = features if isinstance(features, dict) else {}
    text = (sentence_text or "").casefold()
    tense = str(features.get("tense") or "").casefold()
    pos = (part_of_speech or "").casefold()
    if pos == "article":
        code = "en.grammar.articles"
    elif pos == "preposition":
        code = "en.grammar.prepositions"
    elif tense == "past" or any(marker in text for marker in ("yesterday", "last week", "ago")):
        code = "en.grammar.past_simple"
    elif "?" in text:
        code = "en.interaction.questions"
    elif pos == "verb":
        code = "en.grammar.present_simple"
    else:
        code = "en.lexical.high_frequency"
    return get_skill_definition(code)
