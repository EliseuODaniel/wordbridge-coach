//! Pedagogical domain catalog: 18 CEFR-aligned can-do competencies,
//! 16 prerequisite edges, 8 communicative missions with FSRS word injection,
//! adaptive study policy, and FSRS calibration engine.

use serde::{Deserialize, Serialize};

/// Competency catalog version identifier.
pub const COMPETENCY_CATALOG_VERSION: &str = "en-core-v2";

/// Communicative mission catalog version identifier.
pub const MISSION_CATALOG_VERSION: &str = "communication-missions-v2";

/// Single instructional competency definition.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SkillDefinition {
    pub code: &'static str,
    pub language_code: &'static str,
    pub name: &'static str,
    pub description: &'static str,
    pub framework_level: &'static str,
    pub modality: &'static str,
    pub can_do_descriptor: &'static str,
    pub concept_tags: &'static [&'static str],
    pub parent_code: Option<&'static str>,
    pub prerequisite_codes: &'static [&'static str],
    pub sequence: u16,
}

/// Directed prerequisite edge (`prerequisite -> skill`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
pub struct PrerequisiteEdge {
    pub prerequisite_code: &'static str,
    pub skill_code: &'static str,
}

/// All 18 English core competencies ported faithfully from `api/app/pedagogy/catalog.py`.
pub const ENGLISH_CORE_SKILLS: [SkillDefinition; 18] = [
    SkillDefinition {
        code: "en.communication",
        language_code: "en",
        name: "Communicative competence",
        description: "Integrated ability to understand, express, interact and mediate meaning.",
        framework_level: "A1",
        modality: "integrated",
        can_do_descriptor: "Can mobilize developing language resources to accomplish familiar real-life purposes.",
        concept_tags: &["root", "communication"],
        parent_code: None,
        prerequisite_codes: &[],
        sequence: 0,
    },
    SkillDefinition {
        code: "en.reception",
        language_code: "en",
        name: "Reception",
        description: "Understand meaning through reading and listening.",
        framework_level: "A1",
        modality: "reception",
        can_do_descriptor: "Can identify relevant meaning in short, supported everyday input.",
        concept_tags: &["branch", "reception"],
        parent_code: Some("en.communication"),
        prerequisite_codes: &[],
        sequence: 10,
    },
    SkillDefinition {
        code: "en.production",
        language_code: "en",
        name: "Production",
        description: "Express meaning through speech and writing.",
        framework_level: "A1",
        modality: "production",
        can_do_descriptor: "Can produce short, supported utterances about familiar needs and experiences.",
        concept_tags: &["branch", "production"],
        parent_code: Some("en.communication"),
        prerequisite_codes: &[],
        sequence: 20,
    },
    SkillDefinition {
        code: "en.interaction",
        language_code: "en",
        name: "Interaction",
        description: "Co-construct meaning in spoken or written exchange.",
        framework_level: "A1",
        modality: "interaction",
        can_do_descriptor: "Can participate in short exchanges with repetition or support when needed.",
        concept_tags: &["branch", "interaction"],
        parent_code: Some("en.communication"),
        prerequisite_codes: &[],
        sequence: 30,
    },
    SkillDefinition {
        code: "en.mediation",
        language_code: "en",
        name: "Mediation",
        description: "Relay, clarify or summarize meaning for another person.",
        framework_level: "A2",
        modality: "mediation",
        can_do_descriptor: "Can pass on the main point of simple, predictable information.",
        concept_tags: &["branch", "mediation"],
        parent_code: Some("en.communication"),
        prerequisite_codes: &[],
        sequence: 40,
    },
    SkillDefinition {
        code: "en.lexical.high_frequency",
        language_code: "en",
        name: "High-frequency vocabulary in context",
        description: "Recognize and retrieve common words inside short meaningful utterances.",
        framework_level: "A1",
        modality: "reading_writing",
        can_do_descriptor: "Can understand and use familiar everyday words in short contextualized sentences.",
        concept_tags: &["vocabulary", "retrieval", "context"],
        parent_code: Some("en.reception"),
        prerequisite_codes: &[],
        sequence: 11,
    },
    SkillDefinition {
        code: "en.grammar.articles",
        language_code: "en",
        name: "Articles in noun phrases",
        description: "Choose a, an, the, or no article in common concrete contexts.",
        framework_level: "A1",
        modality: "reading_writing",
        can_do_descriptor: "Can form simple noun phrases for familiar people, places, and objects.",
        concept_tags: &["grammar", "articles", "noun_phrase"],
        parent_code: Some("en.production"),
        prerequisite_codes: &["en.lexical.high_frequency"],
        sequence: 21,
    },
    SkillDefinition {
        code: "en.grammar.prepositions",
        language_code: "en",
        name: "Basic prepositions",
        description: "Use frequent prepositions for location, time, and movement.",
        framework_level: "A1",
        modality: "reading_writing",
        can_do_descriptor: "Can describe basic location, time, and movement with familiar expressions.",
        concept_tags: &["grammar", "prepositions", "location", "movement"],
        parent_code: Some("en.production"),
        prerequisite_codes: &["en.lexical.high_frequency"],
        sequence: 22,
    },
    SkillDefinition {
        code: "en.grammar.present_simple",
        language_code: "en",
        name: "Present simple",
        description: "Describe routines, states, and repeated actions with basic agreement.",
        framework_level: "A1",
        modality: "reading_writing",
        can_do_descriptor: "Can give simple information about routines and everyday facts.",
        concept_tags: &["grammar", "verb", "present_simple"],
        parent_code: Some("en.production"),
        prerequisite_codes: &["en.lexical.high_frequency"],
        sequence: 23,
    },
    SkillDefinition {
        code: "en.interaction.questions",
        language_code: "en",
        name: "Everyday questions",
        description: "Form and understand common questions and short answers.",
        framework_level: "A2",
        modality: "interaction",
        can_do_descriptor: "Can ask and answer straightforward questions about familiar matters.",
        concept_tags: &["interaction", "questions", "auxiliaries"],
        parent_code: Some("en.interaction"),
        prerequisite_codes: &["en.grammar.present_simple"],
        sequence: 31,
    },
    SkillDefinition {
        code: "en.grammar.past_simple",
        language_code: "en",
        name: "Past-time reference",
        description: "Refer to completed past events using common regular and irregular forms.",
        framework_level: "A2",
        modality: "reading_writing",
        can_do_descriptor: "Can describe in simple terms a past event or personal experience.",
        concept_tags: &["grammar", "verb", "past_simple"],
        parent_code: Some("en.production"),
        prerequisite_codes: &["en.grammar.present_simple"],
        sequence: 24,
    },
    SkillDefinition {
        code: "en.lexical.collocations",
        language_code: "en",
        name: "Common collocations",
        description: "Retrieve common multiword units rather than translating isolated words.",
        framework_level: "A2",
        modality: "reading_writing",
        can_do_descriptor: "Can use common phrases and lexical combinations in routine situations.",
        concept_tags: &["vocabulary", "collocation", "chunks"],
        parent_code: Some("en.production"),
        prerequisite_codes: &["en.lexical.high_frequency"],
        sequence: 25,
    },
    SkillDefinition {
        code: "en.writing.connected_sentences",
        language_code: "en",
        name: "Connected sentences",
        description: "Connect short clauses to explain or narrate with basic cohesion.",
        framework_level: "B1",
        modality: "writing",
        can_do_descriptor: "Can write connected text on familiar topics and personal experiences.",
        concept_tags: &["writing", "cohesion", "sentence_connection"],
        parent_code: Some("en.production"),
        prerequisite_codes: &["en.grammar.present_simple", "en.grammar.past_simple"],
        sequence: 26,
    },
    SkillDefinition {
        code: "en.speaking.read_aloud_intelligibility",
        language_code: "en",
        name: "Read-aloud intelligibility",
        description: "Produce a practiced sentence clearly enough for robust transcription.",
        framework_level: "A1",
        modality: "speaking",
        can_do_descriptor: "Can pronounce a limited repertoire of familiar words and phrases intelligibly.",
        concept_tags: &["speaking", "intelligibility", "read_aloud"],
        parent_code: Some("en.production"),
        prerequisite_codes: &["en.lexical.high_frequency"],
        sequence: 27,
    },
    SkillDefinition {
        code: "en.listening.everyday_main_idea",
        language_code: "en",
        name: "Everyday listening",
        description: "Identify the main idea and key details in short, clear everyday speech.",
        framework_level: "A2",
        modality: "listening",
        can_do_descriptor: "Can understand enough to meet concrete needs when speech is clear and slow.",
        concept_tags: &["listening", "main_idea", "details"],
        parent_code: Some("en.reception"),
        prerequisite_codes: &["en.lexical.high_frequency"],
        sequence: 12,
    },
    SkillDefinition {
        code: "en.speaking.short_turns",
        language_code: "en",
        name: "Short spoken turns",
        description: "Produce short spontaneous turns about familiar topics.",
        framework_level: "A2",
        modality: "speaking",
        can_do_descriptor: "Can give a simple description or account in a short series of phrases.",
        concept_tags: &["speaking", "spontaneous", "familiar_topics"],
        parent_code: Some("en.production"),
        prerequisite_codes: &[
            "en.speaking.read_aloud_intelligibility",
            "en.grammar.present_simple",
        ],
        sequence: 28,
    },
    SkillDefinition {
        code: "en.interaction.topic_exchange",
        language_code: "en",
        name: "Sustained familiar exchange",
        description: "Respond substantively and add a relevant follow-up in a familiar conversation.",
        framework_level: "B1",
        modality: "interaction",
        can_do_descriptor: "Can enter unprepared into conversation on familiar topics and exchange relevant detail.",
        concept_tags: &["interaction", "conversation", "follow_up"],
        parent_code: Some("en.interaction"),
        prerequisite_codes: &["en.interaction.questions", "en.speaking.short_turns"],
        sequence: 32,
    },
    SkillDefinition {
        code: "en.mediation.relay_main_point",
        language_code: "en",
        name: "Relay the main point",
        description: "Restate the important point of short everyday information for another person.",
        framework_level: "A2",
        modality: "mediation",
        can_do_descriptor: "Can convey the main point involved in short, simple texts on everyday subjects.",
        concept_tags: &["mediation", "summary", "relay"],
        parent_code: Some("en.mediation"),
        prerequisite_codes: &[
            "en.listening.everyday_main_idea",
            "en.writing.connected_sentences",
        ],
        sequence: 41,
    },
];

/// Returns all 16 directed prerequisite edges from the English competency catalog.
pub fn prerequisite_edges() -> Vec<PrerequisiteEdge> {
    let mut edges = Vec::with_capacity(16);
    for skill in &ENGLISH_CORE_SKILLS {
        for prereq in skill.prerequisite_codes {
            edges.push(PrerequisiteEdge {
                prerequisite_code: prereq,
                skill_code: skill.code,
            });
        }
    }
    edges
}

/// Looks up a skill definition by code.
pub fn get_skill_definition(code: &str) -> Option<&'static SkillDefinition> {
    ENGLISH_CORE_SKILLS.iter().find(|s| s.code == code)
}

/// Conservatively infers one primary skill for legacy lexicon/sentence content.
pub fn infer_primary_skill(
    language_code: &str,
    part_of_speech: &str,
    tense: Option<&str>,
    sentence_text: &str,
) -> Option<&'static SkillDefinition> {
    if !language_code.eq_ignore_ascii_case("en") {
        return None;
    }
    let text = sentence_text.to_ascii_lowercase();
    let tense_norm = tense.unwrap_or_default().to_ascii_lowercase();
    let pos = part_of_speech.to_ascii_lowercase();

    let code = if pos == "article" {
        "en.grammar.articles"
    } else if pos == "preposition" {
        "en.grammar.prepositions"
    } else if tense_norm == "past"
        || text.contains("yesterday")
        || text.contains("last week")
        || text.contains("ago")
    {
        "en.grammar.past_simple"
    } else if text.contains('?') {
        "en.interaction.questions"
    } else if pos == "verb" {
        "en.grammar.present_simple"
    } else {
        "en.lexical.high_frequency"
    };

    get_skill_definition(code)
}

/// Communicative mission definition (4 ported from v1 + 4 everyday/workplace v2 missions).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CommunicationMission {
    pub id: &'static str,
    pub slug: &'static str,
    pub title: &'static str,
    pub description: &'static str,
    pub scenario: &'static str,
    pub learner_role: &'static str,
    pub coach_role: &'static str,
    pub mission_type: &'static str,
    pub cefr_level: &'static str,
    pub domain: &'static str,
    pub target_skill_code: &'static str,
    pub can_do: &'static str,
    pub learning_goal: &'static str,
    pub expected_intent: &'static str,
    pub success_criteria: &'static [&'static str],
    pub default_target_lemmas: &'static [&'static str],
    pub opening: &'static str,
}

/// Built-in catalog of 8 communicative missions.
pub const COMMUNICATION_MISSIONS: [CommunicationMission; 8] = [
    CommunicationMission {
        id: "order-cafe-a1",
        slug: "order-cafe-a1",
        title: "Pedir em um café",
        description: "Fazer um pedido simples de bebida e comida e confirmar um detalhe.",
        scenario: "Você está em um café e quer pedir uma bebida e algo para comer.",
        learner_role: "cliente",
        coach_role: "atendente do café",
        mission_type: "interaction",
        cefr_level: "A1",
        domain: "food",
        target_skill_code: "en.interaction.questions",
        can_do: "Fazer um pedido simples e responder a uma pergunta de confirmação.",
        learning_goal: "make a clear café order and confirm one detail",
        expected_intent: "order_food_and_drink",
        success_criteria: &[
            "pedir dois itens",
            "usar uma forma cortês",
            "confirmar ou corrigir um detalhe",
        ],
        default_target_lemmas: &["coffee", "order", "please", "small", "water"],
        opening: "Hi! What can I get for you today?",
    },
    CommunicationMission {
        id: "change-appointment-a2",
        slug: "change-appointment-a2",
        title: "Remarcar um compromisso",
        description: "Explicar brevemente um imprevisto e negociar um novo horário.",
        scenario: "Você precisa explicar que não poderá ir e combinar um novo horário.",
        learner_role: "pessoa que precisa remarcar",
        coach_role: "recepcionista",
        mission_type: "interaction",
        cefr_level: "A2",
        domain: "daily_routine",
        target_skill_code: "en.interaction.topic_exchange",
        can_do: "Explicar brevemente um problema e negociar uma alternativa.",
        learning_goal: "reschedule an appointment with a reason and an alternative",
        expected_intent: "reschedule_appointment",
        success_criteria: &[
            "explicar o motivo brevemente",
            "propor outro horário",
            "confirmar o acordo final",
        ],
        default_target_lemmas: &["appointment", "change", "available", "schedule", "confirm"],
        opening: "Hello, this is Green Street Clinic. How can I help?",
    },
    CommunicationMission {
        id: "relay-message-a2",
        slug: "relay-message-a2",
        title: "Repassar uma mensagem",
        description: "Explicar o ponto principal de um aviso e a próxima ação para um colega.",
        scenario: "Um colega não entendeu um aviso. Explique em palavras simples o ponto principal e o que ele deve fazer.",
        learner_role: "colega que entendeu o aviso",
        coach_role: "colega que pede ajuda",
        mission_type: "mediation",
        cefr_level: "A2",
        domain: "work_standup",
        target_skill_code: "en.mediation.relay_main_point",
        can_do: "Repassar o sentido principal de uma mensagem curta com linguagem simples.",
        learning_goal: "relay the main point and next action from a short notice",
        expected_intent: "mediate_short_message",
        success_criteria: &[
            "dizer o ponto principal",
            "explicar a ação necessária",
            "checar se a outra pessoa entendeu",
        ],
        default_target_lemmas: &["meeting", "notice", "important", "prepare", "clear"],
        opening: "I missed the notice about tomorrow's meeting. What do I need to know?",
    },
    CommunicationMission {
        id: "compare-options-b1",
        slug: "compare-options-b1",
        title: "Comparar duas opções",
        description: "Comparar trem e ônibus para uma viagem, justificar a escolha e responder a um contraponto.",
        scenario: "Vocês estão escolhendo entre viajar de trem ou de ônibus para um fim de semana.",
        learner_role: "pessoa que recomenda uma opção",
        coach_role: "amigo que apresenta contrapontos",
        mission_type: "interaction",
        cefr_level: "B1",
        domain: "travel",
        target_skill_code: "en.interaction.topic_exchange",
        can_do: "Comparar opções, justificar uma preferência e responder a um contraponto.",
        learning_goal: "compare travel options and defend a practical recommendation",
        expected_intent: "compare_and_recommend",
        success_criteria: &[
            "comparar custo e tempo",
            "justificar a preferência",
            "responder a um contraponto",
        ],
        default_target_lemmas: &["faster", "cheaper", "comfortable", "prefer", "weekend"],
        opening: "Should we take the train or the bus for our weekend trip?",
    },
    CommunicationMission {
        id: "daily-standup-b1",
        slug: "work-standup",
        title: "Daily Standup Clarity",
        description: "Report yesterday's progress, today's plan, and blockers concisely.",
        scenario: "Você está na daily do time e precisa resumir o que concluiu ontem, o plano de hoje e um bloqueio.",
        learner_role: "membro do time de produto/engenharia",
        coach_role: "tech lead conduzindo a daily",
        mission_type: "production",
        cefr_level: "B1",
        domain: "work_standup",
        target_skill_code: "en.speaking.short_turns",
        can_do: "Apresentar uma atualização objetiva de progresso, prioridades e impedimentos.",
        learning_goal: "deliver a concise daily standup update with yesterday, today, and blockers",
        expected_intent: "give_standup_update",
        success_criteria: &[
            "relatar o que terminou ontem no passado",
            "declarar o foco de hoje",
            "mencionar um bloqueio ou dependência com clareza",
        ],
        default_target_lemmas: &["update", "blocker", "review", "priority", "deploy"],
        opening: "Morning! Ready for your quick standup update — what did you finish yesterday and what is your focus today?",
    },
    CommunicationMission {
        id: "return-product-a2",
        slug: "return-product-a2",
        title: "Devolver um produto na loja",
        description: "Explicar o defeito de um item comprado e solicitar troca ou reembolso.",
        scenario: "Você comprou um fone de ouvido que parou de funcionar e foi à loja pedir troca ou reembolso.",
        learner_role: "cliente devolvendo um produto",
        coach_role: "atendente de pós-venda",
        mission_type: "interaction",
        cefr_level: "A2",
        domain: "shopping",
        target_skill_code: "en.interaction.questions",
        can_do: "Descrever um problema simples em um produto e negociar troca ou reembolso.",
        learning_goal: "explain a product defect politely and request a refund or exchange",
        expected_intent: "return_defective_item",
        success_criteria: &[
            "explicar o defeito encontrado",
            "informar quando comprou ou mostrar o recibo",
            "pedir troca ou reembolso com clareza",
        ],
        default_target_lemmas: &["receipt", "refund", "exchange", "broken", "return"],
        opening: "Hi there, welcome to customer service. How can I help you with your purchase today?",
    },
    CommunicationMission {
        id: "explain-delay-bug-b1",
        slug: "explain-delay-bug-b1",
        title: "Explicar um atraso ou bug",
        description: "Comunicar a causa de um atraso técnico, o impacto e o novo prazo de entrega.",
        scenario: "Uma entrega importante atrasou por causa de um bug inesperado. Explique o cenário sem pânico e proponha um plano.",
        learner_role: "responsável pela entrega",
        coach_role: "gerente de projeto / stakeholder",
        mission_type: "interaction",
        cefr_level: "B1",
        domain: "work_standup",
        target_skill_code: "en.writing.connected_sentences",
        can_do: "Explicar a causa de um atraso técnico, o impacto real e o plano de mitigação.",
        learning_goal: "explain a bug or delay clearly, state impact, and commit to a revised ETA",
        expected_intent: "explain_delay_and_mitigation",
        success_criteria: &[
            "explicar a causa raiz em linguagem simples",
            "declarar o impacto e o que já está sendo feito",
            "informar um novo prazo realista",
        ],
        default_target_lemmas: &["delay", "issue", "fix", "impact", "deadline"],
        opening: "Hey, I noticed the release hasn't gone out yet. Can you walk me through what happened and when we can expect it?",
    },
    CommunicationMission {
        id: "summarize-article-b2",
        slug: "summarize-article-b2",
        title: "Resumir um artigo para o time",
        description: "Sintetizar os argumentos centrais de um artigo técnico ou de negócios e destacar a conclusão prática.",
        scenario: "Você leu um artigo relevante sobre produtividade/tecnologia e precisa resumir os pontos-chave para um colega.",
        learner_role: "colega que leu o artigo",
        coach_role: "colega curioso fazendo uma pergunta de aprofundamento",
        mission_type: "mediation",
        cefr_level: "B2",
        domain: "mediation",
        target_skill_code: "en.mediation.relay_main_point",
        can_do: "Resumir argumentos centrais, contrastar evidências e responder a perguntas sobre a conclusão.",
        learning_goal: "summarize an article's thesis, key evidence, and practical takeaway",
        expected_intent: "summarize_and_synthesize",
        success_criteria: &[
            "apresentar a tese central em 1-2 frases",
            "citar pelo menos um argumento ou evidência",
            "conectar com uma aplicação prática",
        ],
        default_target_lemmas: &["summary", "evidence", "highlight", "conclusion", "approach"],
        opening: "You mentioned you read a great article this morning. What was the main takeaway?",
    },
];

/// Looks up a built-in mission by `id` or `slug`.
pub fn get_communication_mission(id_or_slug: &str) -> Option<&'static CommunicationMission> {
    COMMUNICATION_MISSIONS
        .iter()
        .find(|m| m.id == id_or_slug || m.slug == id_or_slug)
}

/// Active mission prompt with 3-5 FSRS target words injected for pushed output.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ActiveMissionPrompt {
    pub mission_id: String,
    pub title: String,
    pub cefr_level: String,
    pub opening: String,
    pub injected_target_words: Vec<String>,
    pub pushed_output_instruction_pt: String,
}

/// Injects 3-5 FSRS target words into a mission for pushed output practice,
/// falling back to the mission's default target lemmas if fewer than 3 unique FSRS words are available.
pub fn inject_target_words(
    mission: &CommunicationMission,
    fsrs_target_words: &[String],
) -> ActiveMissionPrompt {
    let mut selected: Vec<String> = Vec::with_capacity(5);
    for w in fsrs_target_words {
        let norm = w.trim().to_ascii_lowercase();
        if !norm.is_empty() && !selected.contains(&norm) {
            selected.push(norm);
            if selected.len() == 5 {
                break;
            }
        }
    }
    if selected.len() < 3 {
        for fallback in mission.default_target_lemmas {
            let norm = fallback.to_ascii_lowercase();
            if !selected.contains(&norm) {
                selected.push(norm);
                if selected.len() >= 3 {
                    break;
                }
            }
        }
    }

    let word_list = selected.join(", ");
    ActiveMissionPrompt {
        mission_id: mission.id.to_string(),
        title: mission.title.to_string(),
        cefr_level: mission.cefr_level.to_string(),
        opening: mission.opening.to_string(),
        injected_target_words: selected,
        pushed_output_instruction_pt: format!(
            "Tente usar naturalmente estas palavras do seu FSRS durante a conversa: {word_list}."
        ),
    }
}

/// Learner-selected study intensity.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Intensity {
    Light,
    Balanced,
    Intensive,
}

/// Observed retention relative to target retention.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RetentionBand {
    InsufficientData,
    BelowTarget,
    OnTarget,
    AboveTarget,
}

/// Due-queue workload pressure classification.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReviewPressure {
    Low,
    Moderate,
    High,
    Overloaded,
}

/// Inputs to the adaptive study policy engine.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AdaptivePolicyInput {
    pub intensity: Intensity,
    pub desired_retention: f64,
    pub observed_retention: Option<f64>,
    pub due_count: u32,
    pub daily_review_limit: u32,
    pub daily_new_limit: u32,
    pub streak_days: u32,
}

/// Recommended study pace, mode, and PT-BR rationale (`why_now`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdaptivePolicyDecision {
    pub retention_band: RetentionBand,
    pub review_pressure: ReviewPressure,
    pub recommended_new_cards: u32,
    pub recommended_review_cap: u32,
    pub recommended_mode: String,
    pub why_now: String,
}

/// Computes adaptive study pace and PT-BR `"why_now"` rationale.
pub fn compute_adaptive_policy(input: &AdaptivePolicyInput) -> AdaptivePolicyDecision {
    let retention_band = match input.observed_retention {
        None => RetentionBand::InsufficientData,
        Some(obs) if obs < input.desired_retention - 0.04 => RetentionBand::BelowTarget,
        Some(obs) if obs > input.desired_retention + 0.04 => RetentionBand::AboveTarget,
        Some(_) => RetentionBand::OnTarget,
    };

    let limit = input.daily_review_limit.max(1) as f64;
    let load_ratio = input.due_count as f64 / limit;
    let review_pressure = if load_ratio >= 1.1 {
        ReviewPressure::Overloaded
    } else if load_ratio >= 0.75 {
        ReviewPressure::High
    } else if load_ratio >= 0.35 {
        ReviewPressure::Moderate
    } else {
        ReviewPressure::Low
    };

    let intensity_scale = match input.intensity {
        Intensity::Light => 0.6,
        Intensity::Balanced => 1.0,
        Intensity::Intensive => 1.35,
    };

    let base_new = ((input.daily_new_limit as f64) * intensity_scale).round() as u32;
    let recommended_new_cards = match (review_pressure, retention_band) {
        (ReviewPressure::Overloaded, _) => 0,
        (ReviewPressure::High, RetentionBand::BelowTarget) => 0,
        (ReviewPressure::High, _) => (base_new / 3).max(2).min(base_new),
        (_, RetentionBand::BelowTarget) => (base_new / 2).max(3).min(base_new),
        _ => base_new,
    };

    let recommended_review_cap = match input.intensity {
        Intensity::Light => input.daily_review_limit.min(40),
        Intensity::Balanced => input.daily_review_limit,
        Intensity::Intensive => input.daily_review_limit.saturating_add(30),
    };

    let (recommended_mode, why_now) = match (review_pressure, retention_band) {
        (ReviewPressure::Overloaded, _) => (
            "review".to_string(),
            format!(
                "Sua fila tem {} revisões vencidas. Vamos pausar cartas novas hoje para estabilizar a retenção sem sobrecarga.",
                input.due_count
            ),
        ),
        (_, RetentionBand::BelowTarget) => (
            "review".to_string(),
            "Sua retenção observada está abaixo da meta. Priorizar revisões guiadas agora evita esquecimento em cascata."
                .to_string(),
        ),
        (ReviewPressure::Low, RetentionBand::AboveTarget) => (
            "mission".to_string(),
            "Sua retenção está acima da meta e a fila está leve — ótimo momento para praticar produção ativa em uma missão."
                .to_string(),
        ),
        (ReviewPressure::Low, _) => (
            "all".to_string(),
            format!(
                "Fila tranquila ({} revisões). Combinamos revisão rápida com {} palavras novas em contexto.",
                input.due_count, recommended_new_cards
            ),
        ),
        _ => (
            "all".to_string(),
            format!(
                "Ritmo equilibrado: {} revisões pendentes com retenção saudável. Mantemos o plano padrão de hoje.",
                input.due_count
            ),
        ),
    };

    AdaptivePolicyDecision {
        retention_band,
        review_pressure,
        recommended_new_cards,
        recommended_review_cap,
        recommended_mode,
        why_now,
    }
}

/// Single review observation for FSRS calibration.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct CalibrationSample {
    pub predicted_retrievability: f64,
    pub recalled: bool,
    pub delayed_recall: bool,
    pub support_used: bool,
}

/// Calibration histogram bucket comparing predicted vs observed retention.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CalibrationBucket {
    pub bin_start: f64,
    pub bin_end: f64,
    pub count: usize,
    pub mean_predicted: f64,
    pub observed_retention: f64,
}

/// Overall calibration verdict.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CalibrationStatus {
    InsufficientData,
    Calibrated,
    Overconfident,
    Underconfident,
}

/// Full FSRS calibration & support-dependency report.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CalibrationReport {
    pub status: CalibrationStatus,
    pub sample_size: usize,
    pub min_samples_required: usize,
    pub target_retention: f64,
    pub observed_retention: f64,
    pub brier_score: f64,
    pub rmse_bins: f64,
    pub log_loss: f64,
    pub delayed_recall_accuracy: Option<f64>,
    pub support_dependency_ratio: f64,
    pub buckets: Vec<CalibrationBucket>,
}

/// Computes Brier score, RMSE across probability bins, log-loss, delayed recall accuracy,
/// and support dependency ratio. Returns `CalibrationStatus::InsufficientData` when
/// `samples.len() < min_samples_required`.
pub fn compute_calibration_report(
    samples: &[CalibrationSample],
    target_retention: f64,
    min_samples_required: usize,
) -> CalibrationReport {
    let n = samples.len();
    if n == 0 {
        return CalibrationReport {
            status: CalibrationStatus::InsufficientData,
            sample_size: 0,
            min_samples_required,
            target_retention,
            observed_retention: 0.0,
            brier_score: 0.0,
            rmse_bins: 0.0,
            log_loss: 0.0,
            delayed_recall_accuracy: None,
            support_dependency_ratio: 0.0,
            buckets: Vec::new(),
        };
    }

    let mut brier_sum = 0.0;
    let mut log_loss_sum = 0.0;
    let mut recalled_count = 0usize;
    let mut delayed_total = 0usize;
    let mut delayed_recalled = 0usize;
    let mut support_count = 0usize;
    let mut pred_sum = 0.0;

    // 5 buckets of width 0.20 covering [0.0, 1.0].
    let mut bin_counts = [0usize; 5];
    let mut bin_pred_sum = [0.0f64; 5];
    let mut bin_obs_sum = [0.0f64; 5];

    for s in samples {
        let p = s.predicted_retrievability.clamp(1e-6, 1.0 - 1e-6);
        let y = if s.recalled { 1.0 } else { 0.0 };
        brier_sum += (p - y).powi(2);
        log_loss_sum += -(y * p.ln() + (1.0 - y) * (1.0 - p).ln());
        pred_sum += p;

        if s.recalled {
            recalled_count += 1;
        }
        if s.delayed_recall {
            delayed_total += 1;
            if s.recalled {
                delayed_recalled += 1;
            }
        }
        if s.support_used {
            support_count += 1;
        }

        let bin_idx = ((p * 5.0).floor() as usize).min(4);
        bin_counts[bin_idx] += 1;
        bin_pred_sum[bin_idx] += p;
        bin_obs_sum[bin_idx] += y;
    }

    let nf = n as f64;
    let observed_retention = recalled_count as f64 / nf;
    let mean_predicted = pred_sum / nf;
    let brier_score = brier_sum / nf;
    let log_loss = log_loss_sum / nf;
    let support_dependency_ratio = support_count as f64 / nf;
    let delayed_recall_accuracy = if delayed_total > 0 {
        Some(delayed_recalled as f64 / delayed_total as f64)
    } else {
        None
    };

    let mut buckets = Vec::new();
    let mut weighted_sq_err = 0.0;
    for i in 0..5 {
        let count = bin_counts[i];
        if count == 0 {
            continue;
        }
        let mp = bin_pred_sum[i] / count as f64;
        let obs = bin_obs_sum[i] / count as f64;
        weighted_sq_err += (count as f64 / nf) * (mp - obs).powi(2);
        buckets.push(CalibrationBucket {
            bin_start: i as f64 * 0.2,
            bin_end: (i + 1) as f64 * 0.2,
            count,
            mean_predicted: mp,
            observed_retention: obs,
        });
    }
    let rmse_bins = weighted_sq_err.sqrt();

    let status = if n < min_samples_required {
        CalibrationStatus::InsufficientData
    } else if mean_predicted - observed_retention > 0.05 {
        CalibrationStatus::Overconfident
    } else if observed_retention - mean_predicted > 0.05 {
        CalibrationStatus::Underconfident
    } else {
        CalibrationStatus::Calibrated
    };

    CalibrationReport {
        status,
        sample_size: n,
        min_samples_required,
        target_retention,
        observed_retention,
        brier_score,
        rmse_bins,
        log_loss,
        delayed_recall_accuracy,
        support_dependency_ratio,
        buckets,
    }
}

/// Paul Nation's Four Strands of a balanced language course (25% each).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Strand {
    MeaningInput,
    MeaningOutput,
    LanguageFocused,
    Fluency,
}

impl Strand {
    /// Human-readable PT-BR label for the strand.
    pub fn label_pt(self) -> &'static str {
        match self {
            Strand::MeaningInput => "Input com significado (Leitura & Escuta)",
            Strand::MeaningOutput => "Output com significado (Fala & Missões)",
            Strand::LanguageFocused => "Foco na língua (FSRS, Cloze & Contrastivo)",
            Strand::Fluency => "Desenvolvimento de fluência (Ritmo & Repetição rápida)",
        }
    }
}

/// Aggregated study activity entry attributed to one of the Four Strands.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct StrandActivity {
    pub strand: Strand,
    pub minutes: f64,
    pub events: u32,
}

/// Balance status of a strand relative to Paul Nation's 25% target.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StrandStatus {
    UnderTarget,
    Balanced,
    OverTarget,
}

/// Per-strand telemetry metric inside `FourStrandsBalance`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StrandMetric {
    pub strand: Strand,
    pub label_pt: String,
    pub target_pct: f64,
    pub actual_pct: f64,
    pub minutes: f64,
    pub events: u32,
    pub status: StrandStatus,
}

/// Four Strands balance report over a rolling time window.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FourStrandsBalance {
    pub window_days: u32,
    pub total_minutes: f64,
    pub strands: Vec<StrandMetric>,
    pub recommended_strand: Strand,
    pub rationale_pt: String,
}

/// Computes Paul Nation's Four Strands balance (target 25% per strand) over `window_days`.
pub fn compute_four_strands_balance(
    window_days: u32,
    activities: &[StrandActivity],
) -> FourStrandsBalance {
    const ALL_STRANDS: [Strand; 4] = [
        Strand::MeaningInput,
        Strand::MeaningOutput,
        Strand::LanguageFocused,
        Strand::Fluency,
    ];

    let mut minutes_by = [0.0f64; 4];
    let mut events_by = [0u32; 4];

    for act in activities {
        let idx = match act.strand {
            Strand::MeaningInput => 0,
            Strand::MeaningOutput => 1,
            Strand::LanguageFocused => 2,
            Strand::Fluency => 3,
        };
        if act.minutes.is_finite() && act.minutes > 0.0 {
            minutes_by[idx] += act.minutes;
        }
        events_by[idx] = events_by[idx].saturating_add(act.events);
    }

    let total_minutes: f64 = minutes_by.iter().sum();
    let mut strands = Vec::with_capacity(4);
    let mut lowest_idx = 0usize;
    let mut lowest_pct = f64::INFINITY;

    for (idx, &strand) in ALL_STRANDS.iter().enumerate() {
        let minutes = minutes_by[idx];
        let actual_pct = if total_minutes > 0.0 {
            (minutes / total_minutes) * 100.0
        } else {
            0.0
        };
        let status = if total_minutes <= 0.0 || actual_pct < 18.0 {
            StrandStatus::UnderTarget
        } else if actual_pct > 35.0 {
            StrandStatus::OverTarget
        } else {
            StrandStatus::Balanced
        };
        if actual_pct < lowest_pct {
            lowest_pct = actual_pct;
            lowest_idx = idx;
        }
        strands.push(StrandMetric {
            strand,
            label_pt: strand.label_pt().to_string(),
            target_pct: 25.0,
            actual_pct,
            minutes,
            events: events_by[idx],
            status,
        });
    }

    let recommended_strand = ALL_STRANDS[lowest_idx];
    let rationale_pt = if total_minutes <= 0.0 {
        format!(
            "Sem minutos registrados nos últimos {window_days} dias. Comece por {} para equilibrar os 4 pilares (meta de 25% cada).",
            recommended_strand.label_pt()
        )
    } else {
        format!(
            "Nos últimos {window_days} dias ({:.1} min totais), {} está em {:.1}% (meta 25%). Priorize este pilar na próxima sessão.",
            total_minutes,
            recommended_strand.label_pt(),
            lowest_pct
        )
    };

    FourStrandsBalance {
        window_days,
        total_minutes,
        strands,
        recommended_strand,
        rationale_pt,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn catalog_has_exact_18_competencies_and_16_prerequisite_edges() {
        assert_eq!(ENGLISH_CORE_SKILLS.len(), 18);
        let edges = prerequisite_edges();
        assert_eq!(edges.len(), 16);

        let codes: HashSet<&str> = ENGLISH_CORE_SKILLS.iter().map(|s| s.code).collect();
        assert_eq!(codes.len(), 18);
        for edge in edges {
            assert!(codes.contains(edge.prerequisite_code));
            assert!(codes.contains(edge.skill_code));
        }
    }

    #[test]
    fn missions_catalog_has_8_missions_and_injects_3_to_5_target_words() {
        assert_eq!(COMMUNICATION_MISSIONS.len(), 8);
        let standup = get_communication_mission("daily-standup-b1").unwrap();
        let active = inject_target_words(
            standup,
            &[
                "schedule".to_string(),
                "blocker".to_string(),
                "deadline".to_string(),
                "review".to_string(),
            ],
        );
        assert_eq!(active.injected_target_words.len(), 4);
        assert!(active.pushed_output_instruction_pt.contains("schedule"));

        // Fallback fills to at least 3 words
        let active_min = inject_target_words(standup, &["schedule".to_string()]);
        assert!(active_min.injected_target_words.len() >= 3);
    }

    #[test]
    fn adaptive_policy_throttles_new_cards_when_overloaded() {
        let decision = compute_adaptive_policy(&AdaptivePolicyInput {
            intensity: Intensity::Balanced,
            desired_retention: 0.90,
            observed_retention: Some(0.88),
            due_count: 130,
            daily_review_limit: 100,
            daily_new_limit: 15,
            streak_days: 4,
        });
        assert_eq!(decision.review_pressure, ReviewPressure::Overloaded);
        assert_eq!(decision.recommended_new_cards, 0);
        assert_eq!(decision.recommended_mode, "review");
        assert!(!decision.why_now.is_empty());
    }

    #[test]
    fn calibration_reports_insufficient_data_below_threshold_and_metrics_above() {
        let few = vec![CalibrationSample {
            predicted_retrievability: 0.9,
            recalled: true,
            delayed_recall: true,
            support_used: false,
        }];
        let r_few = compute_calibration_report(&few, 0.90, 20);
        assert_eq!(r_few.status, CalibrationStatus::InsufficientData);

        let mut samples = Vec::new();
        for i in 0..25 {
            samples.push(CalibrationSample {
                predicted_retrievability: 0.88,
                recalled: i % 10 != 0, // 88% recalled (22/25)
                delayed_recall: i % 2 == 0,
                support_used: i % 5 == 0,
            });
        }
        let report = compute_calibration_report(&samples, 0.90, 20);
        assert_eq!(report.status, CalibrationStatus::Calibrated);
        assert_eq!(report.sample_size, 25);
        assert!(report.brier_score < 0.2);
        assert!(report.delayed_recall_accuracy.is_some());
        assert!((report.support_dependency_ratio - 0.2).abs() < 1e-6);
    }

    #[test]
    fn four_strands_balance_identifies_under_and_over_target_strands() {
        let activities = vec![
            StrandActivity {
                strand: Strand::LanguageFocused,
                minutes: 50.0,
                events: 25,
            },
            StrandActivity {
                strand: Strand::MeaningInput,
                minutes: 25.0,
                events: 5,
            },
            StrandActivity {
                strand: Strand::MeaningOutput,
                minutes: 20.0,
                events: 4,
            },
            StrandActivity {
                strand: Strand::Fluency,
                minutes: 5.0,
                events: 1,
            },
        ];
        let balance = compute_four_strands_balance(7, &activities);
        assert_eq!(balance.window_days, 7);
        assert!((balance.total_minutes - 100.0).abs() < 1e-6);
        assert_eq!(balance.strands.len(), 4);
        assert_eq!(balance.recommended_strand, Strand::Fluency);
        assert_eq!(
            serde_json::to_string(&Strand::MeaningInput).unwrap(),
            "\"meaning_input\""
        );
        assert_eq!(
            serde_json::to_string(&Strand::LanguageFocused).unwrap(),
            "\"language_focused\""
        );
        let lf = balance
            .strands
            .iter()
            .find(|s| s.strand == Strand::LanguageFocused)
            .unwrap();
        assert_eq!(lf.status, StrandStatus::OverTarget);
        let fl = balance
            .strands
            .iter()
            .find(|s| s.strand == Strand::Fluency)
            .unwrap();
        assert_eq!(fl.status, StrandStatus::UnderTarget);
    }
}
