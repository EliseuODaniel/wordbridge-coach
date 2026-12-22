//! Adaptive IRT (2PL Birdbrain-style) Placement Engine.
//!
//! Selects maximally informative probes from a calibrated 24-item bank spanning
//! CEFR A1–B2 (frequency ranks 1–5000 + PT-BR L1-sensitive grammar/collocation probes)
//! and updates learner ability (`theta`) and standard error (`se`) via Bayesian EAP.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// Default number of adaptive probes in a placement session.
pub const DEFAULT_PLACEMENT_LENGTH: usize = 10;

/// Single calibrated IRT placement probe.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlacementProbe {
    pub probe_id: String,
    pub rank_band: String,
    pub skill_code: String,
    pub difficulty_b: f64,
    pub discrimination_a: f64,
    pub prompt_en: String,
    pub sentence_en: String,
    pub options: Vec<String>,
    pub correct_option: String,
    pub pt_br_hint: String,
    pub explanation_pt: String,
}

/// Curated bank of 24 calibrated English placement probes.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlacementBank {
    pub probes: Vec<PlacementProbe>,
}

impl Default for PlacementBank {
    fn default() -> Self {
        Self::default_bank()
    }
}

impl PlacementBank {
    /// Returns the curated 24-probe A1–B2 placement bank.
    pub fn default_bank() -> Self {
        Self {
            probes: default_probes(),
        }
    }

    /// Returns all probes in the bank.
    pub fn probes(&self) -> &[PlacementProbe] {
        &self.probes
    }

    /// Looks up a probe by its `probe_id`.
    pub fn get_probe(&self, probe_id: &str) -> Option<&PlacementProbe> {
        self.probes.iter().find(|p| p.probe_id == probe_id)
    }
}

/// Recorded response for a single placement probe.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlacementRecord {
    pub probe_id: String,
    pub skill_code: String,
    pub difficulty_b: f64,
    pub discrimination_a: f64,
    pub selected_option: String,
    pub correct: bool,
    pub theta_after: f64,
    pub se_after: f64,
}

/// Running adaptive placement session state.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlacementState {
    pub theta: f64,
    pub se: f64,
    pub asked_ids: Vec<String>,
    pub answers: Vec<PlacementRecord>,
}

impl Default for PlacementState {
    fn default() -> Self {
        Self::new()
    }
}

impl PlacementState {
    /// Creates a fresh placement session centered at prior `theta = 0.0`, `se = 1.0`.
    pub fn new() -> Self {
        Self {
            theta: 0.0,
            se: 1.0,
            asked_ids: Vec::new(),
            answers: Vec::new(),
        }
    }

    /// Returns `true` when the adaptive placement has reached its target length.
    pub fn is_complete(&self) -> bool {
        self.answers.len() >= DEFAULT_PLACEMENT_LENGTH
    }

    /// Selects the next unasked probe maximizing 2PL Fisher information at current `theta`.
    pub fn next_probe<'a>(&self, bank: &'a PlacementBank) -> Option<&'a PlacementProbe> {
        if self.is_complete() {
            return None;
        }
        bank.probes
            .iter()
            .filter(|p| !self.asked_ids.iter().any(|id| id == &p.probe_id))
            .max_by(|lhs, rhs| {
                let info_l = fisher_information(self.theta, lhs.discrimination_a, lhs.difficulty_b);
                let info_r = fisher_information(self.theta, rhs.discrimination_a, rhs.difficulty_b);
                info_l
                    .partial_cmp(&info_r)
                    .unwrap_or(std::cmp::Ordering::Equal)
                    .then_with(|| rhs.probe_id.cmp(&lhs.probe_id))
            })
    }

    /// Records the learner's response to `probe_id`, updates `theta`/`se` via Bayesian EAP,
    /// and returns the appended `PlacementRecord`.
    pub fn record_answer(
        &mut self,
        bank: &PlacementBank,
        probe_id: &str,
        selected_option: &str,
    ) -> Option<PlacementRecord> {
        let probe = bank.get_probe(probe_id)?;
        let correct = selected_option
            .trim()
            .eq_ignore_ascii_case(probe.correct_option.trim());

        let mut observations: Vec<(f64, f64, bool)> = self
            .answers
            .iter()
            .map(|r| (r.discrimination_a, r.difficulty_b, r.correct))
            .collect();
        observations.push((probe.discrimination_a, probe.difficulty_b, correct));

        let (new_theta, new_se) = bayesian_eap_estimate(&observations);
        self.theta = new_theta;
        self.se = new_se;

        if !self.asked_ids.iter().any(|id| id == &probe.probe_id) {
            self.asked_ids.push(probe.probe_id.clone());
        }

        let record = PlacementRecord {
            probe_id: probe.probe_id.clone(),
            skill_code: probe.skill_code.clone(),
            difficulty_b: probe.difficulty_b,
            discrimination_a: probe.discrimination_a,
            selected_option: selected_option.trim().to_string(),
            correct,
            theta_after: new_theta,
            se_after: new_se,
        };
        self.answers.push(record.clone());
        Some(record)
    }

    /// Summarizes the placement outcome into CEFR estimate, rank floor, and weakest domains.
    pub fn summarize_placement(&self) -> PlacementSummary {
        summarize_placement(self)
    }
}

/// Final placement recommendation for bootstrapping FSRS and study focus.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlacementSummary {
    pub estimated_cefr: String,
    pub recommended_rank_floor: u32,
    pub words_marked_familiar: u32,
    pub weakest_domains: Vec<String>,
    pub rationale_pt: String,
}

/// 2PL Item Response Theory probability of a correct answer:
/// `P(theta) = 1 / (1 + exp(-a * (theta - b)))`.
pub fn irt_2pl_probability(theta: f64, discrimination_a: f64, difficulty_b: f64) -> f64 {
    let z = (discrimination_a * (theta - difficulty_b)).clamp(-20.0, 20.0);
    1.0 / (1.0 + (-z).exp())
}

/// 2PL Fisher information `I(theta) = a^2 * P(theta) * (1 - P(theta))`.
pub fn fisher_information(theta: f64, discrimination_a: f64, difficulty_b: f64) -> f64 {
    let p = irt_2pl_probability(theta, discrimination_a, difficulty_b);
    discrimination_a * discrimination_a * p * (1.0 - p)
}

/// Bayesian Expected A Posteriori (EAP) estimator over `[-4.0, 4.0]` with `N(0, 1.25^2)` prior.
///
/// Numerically stable even for all-correct or all-incorrect response patterns.
pub fn bayesian_eap_estimate(observations: &[(f64, f64, bool)]) -> (f64, f64) {
    const STEPS: usize = 161;
    const MIN_THETA: f64 = -4.0;
    const MAX_THETA: f64 = 4.0;
    const PRIOR_SD: f64 = 1.25;

    let step = (MAX_THETA - MIN_THETA) / (STEPS - 1) as f64;
    let mut grid = [0.0f64; STEPS];
    let mut log_weights = [0.0f64; STEPS];
    let mut max_log = f64::NEG_INFINITY;

    for i in 0..STEPS {
        let t = MIN_THETA + i as f64 * step;
        grid[i] = t;
        let prior_log = -0.5 * (t / PRIOR_SD).powi(2);
        let mut ll = prior_log;
        for &(a, b, correct) in observations {
            let p = irt_2pl_probability(t, a, b).clamp(1e-9, 1.0 - 1e-9);
            ll += if correct { p.ln() } else { (1.0 - p).ln() };
        }
        log_weights[i] = ll;
        if ll > max_log {
            max_log = ll;
        }
    }

    let mut weight_sum = 0.0;
    let mut mean_num = 0.0;
    for i in 0..STEPS {
        let w = (log_weights[i] - max_log).exp();
        weight_sum += w;
        mean_num += w * grid[i];
    }

    if weight_sum <= 0.0 || !weight_sum.is_finite() {
        return (0.0, 1.0);
    }

    let mean = mean_num / weight_sum;
    let mut var_num = 0.0;
    for i in 0..STEPS {
        let w = (log_weights[i] - max_log).exp();
        var_num += w * (grid[i] - mean).powi(2);
    }
    let se = (var_num / weight_sum).sqrt().max(0.05);
    (mean, se)
}

/// Summarizes a `PlacementState` into CEFR level, rank floor, familiar word count,
/// weakest skill domains, and a PT-BR rationale.
pub fn summarize_placement(state: &PlacementState) -> PlacementSummary {
    let (estimated_cefr, recommended_rank_floor) = if state.theta < -0.75 {
        ("A1".to_string(), 1u32)
    } else if state.theta < 0.15 {
        ("A2".to_string(), 500u32)
    } else if state.theta < 1.05 {
        ("B1".to_string(), 1500u32)
    } else {
        ("B2".to_string(), 3000u32)
    };

    let words_marked_familiar = recommended_rank_floor.saturating_sub(1);

    // Aggregate accuracy per skill_code to surface up to 3 weakest domains.
    let mut stats: HashMap<&str, (usize, usize)> = HashMap::new();
    for rec in &state.answers {
        let entry = stats.entry(rec.skill_code.as_str()).or_insert((0, 0));
        entry.0 += 1;
        if rec.correct {
            entry.1 += 1;
        }
    }

    let mut domain_scores: Vec<(&str, f64, usize)> = stats
        .into_iter()
        .filter(|(_, (total, correct))| *correct < *total)
        .map(|(code, (total, correct))| (code, correct as f64 / total as f64, total - correct))
        .collect();

    domain_scores.sort_by(|a, b| {
        a.1.partial_cmp(&b.1)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| b.2.cmp(&a.2))
            .then_with(|| a.0.cmp(b.0))
    });

    let weakest_domains: Vec<String> = domain_scores
        .into_iter()
        .take(3)
        .map(|(code, _, _)| code.to_string())
        .collect();

    let total = state.answers.len();
    let correct_count = state.answers.iter().filter(|r| r.correct).count();
    let focus_note = if weakest_domains.is_empty() {
        "Desempenho sólido em todos os domínios avaliados.".to_string()
    } else {
        format!("Foco inicial sugerido em: {}.", weakest_domains.join(", "))
    };

    let rationale_pt = format!(
        "Nível estimado: {estimated_cefr} (theta {:.2}, erro padrão {:.2}, {correct_count}/{total} acertos). Começamos a partir do rank {recommended_rank_floor} (marcando {words_marked_familiar} palavras mais frequentes como familiares). {focus_note}",
        state.theta, state.se
    );

    PlacementSummary {
        estimated_cefr,
        recommended_rank_floor,
        words_marked_familiar,
        weakest_domains,
        rationale_pt,
    }
}

fn default_probes() -> Vec<PlacementProbe> {
    vec![
        // --- A1 (ranks 1-500, b: -2.1 .. -1.1) ---
        PlacementProbe {
            probe_id: "pl-a1-01".into(),
            rank_band: "A1 (1-500)".into(),
            skill_code: "en.grammar.present_simple".into(),
            difficulty_b: -2.1,
            discrimination_a: 1.2,
            prompt_en: "Choose the natural everyday form:".into(),
            sentence_en: "She ___ coffee every morning before work.".into(),
            options: vec!["drink".into(), "drinks".into(), "drinking".into(), "drank".into()],
            correct_option: "drinks".into(),
            pt_br_hint: "Rotina na 3ª pessoa do singular (he/she/it).".into(),
            explanation_pt: "No Present Simple com he/she/it, o verbo recebe -s: 'She drinks'.".into(),
        },
        PlacementProbe {
            probe_id: "pl-a1-02".into(),
            rank_band: "A1 (1-500)".into(),
            skill_code: "en.grammar.articles".into(),
            difficulty_b: -1.9,
            discrimination_a: 1.15,
            prompt_en: "Complete with the right article:".into(),
            sentence_en: "He is ___ engineer at a local company.".into(),
            options: vec!["a".into(), "an".into(), "the".into(), "no article".into()],
            correct_option: "an".into(),
            pt_br_hint: "Profissões em inglês usam artigo indefinido; observe o som inicial.".into(),
            explanation_pt: "Usamos 'an' antes de som de vogal ('an engineer') e sempre com profissões no singular.".into(),
        },
        PlacementProbe {
            probe_id: "pl-a1-03".into(),
            rank_band: "A1 (1-500)".into(),
            skill_code: "en.grammar.prepositions".into(),
            difficulty_b: -1.65,
            discrimination_a: 1.3,
            prompt_en: "Choose the natural preposition for days:".into(),
            sentence_en: "Our team meets ___ Monday mornings.".into(),
            options: vec!["in".into(), "on".into(), "at".into(), "to".into()],
            correct_option: "on".into(),
            pt_br_hint: "Dias da semana usam uma preposição específica em inglês.".into(),
            explanation_pt: "Em inglês, dias da semana e datas usam 'on': 'on Monday mornings'.".into(),
        },
        PlacementProbe {
            probe_id: "pl-a1-04".into(),
            rank_band: "A1 (1-500)".into(),
            skill_code: "en.interaction.questions".into(),
            difficulty_b: -1.45,
            discrimination_a: 1.35,
            prompt_en: "Form a natural yes/no question:".into(),
            sentence_en: "___ you live near the subway station?".into(),
            options: vec!["Do".into(), "Are".into(), "Does".into(), "Is".into()],
            correct_option: "Do".into(),
            pt_br_hint: "Perguntas com verbos de ação no presente precisam de auxiliar.".into(),
            explanation_pt: "Com 'you' e verbo principal ('live'), usamos o auxiliar 'Do': 'Do you live...?'.".into(),
        },
        PlacementProbe {
            probe_id: "pl-a1-05".into(),
            rank_band: "A1 (1-500)".into(),
            skill_code: "en.lexical.high_frequency".into(),
            difficulty_b: -1.25,
            discrimination_a: 1.25,
            prompt_en: "Pick the right existential structure:".into(),
            sentence_en: "___ a good bakery right across the street.".into(),
            options: vec!["Have".into(), "There is".into(), "It has".into(), "There are".into()],
            correct_option: "There is".into(),
            pt_br_hint: "Em inglês, 'tem/existe' no singular não usa 'have'.".into(),
            explanation_pt: "Para indicar existência no singular, use 'There is' (nunca 'Have').".into(),
        },
        PlacementProbe {
            probe_id: "pl-a1-06".into(),
            rank_band: "A1 (1-500)".into(),
            skill_code: "en.grammar.present_simple".into(),
            difficulty_b: -1.05,
            discrimination_a: 1.2,
            prompt_en: "Choose the natural sentence for weather:".into(),
            sentence_en: "Take an umbrella because ___ raining outside.".into(),
            options: vec!["is".into(), "it is".into(), "there is".into(), "has".into()],
            correct_option: "it is".into(),
            pt_br_hint: "Frases em inglês exigem sujeito explícito, mesmo para clima.".into(),
            explanation_pt: "O inglês exige sujeito gramatical ('dummy it'): 'it is raining'.".into(),
        },
        // --- A2 (ranks 501-1500, b: -0.85 .. -0.05) ---
        PlacementProbe {
            probe_id: "pl-a2-01".into(),
            rank_band: "A2 (501-1500)".into(),
            skill_code: "en.grammar.past_simple".into(),
            difficulty_b: -0.85,
            discrimination_a: 1.35,
            prompt_en: "Complete the past question:".into(),
            sentence_en: "Where ___ you buy that jacket yesterday?".into(),
            options: vec!["did".into(), "were".into(), "do".into(), "have".into()],
            correct_option: "did".into(),
            pt_br_hint: "Passado simples em pergunta com verbo de ação ('buy').".into(),
            explanation_pt: "Perguntas no Past Simple com verbo de ação usam 'did' + verbo na forma base.".into(),
        },
        PlacementProbe {
            probe_id: "pl-a2-02".into(),
            rank_band: "A2 (501-1500)".into(),
            skill_code: "en.grammar.prepositions".into(),
            difficulty_b: -0.65,
            discrimination_a: 1.4,
            prompt_en: "Choose the natural verb + preposition:".into(),
            sentence_en: "I like to listen ___ podcasts while commuting.".into(),
            options: vec!["to".into(), "at".into(), "for".into(), "no preposition".into()],
            correct_option: "to".into(),
            pt_br_hint: "Em inglês, 'listen' exige preposição antes do objeto.".into(),
            explanation_pt: "Diferente de 'ouvir música', em inglês dizemos sempre 'listen to podcasts'.".into(),
        },
        PlacementProbe {
            probe_id: "pl-a2-03".into(),
            rank_band: "A2 (501-1500)".into(),
            skill_code: "en.lexical.collocations".into(),
            difficulty_b: -0.45,
            discrimination_a: 1.45,
            prompt_en: "Choose the natural collocation:".into(),
            sentence_en: "We need to ___ a decision before Friday.".into(),
            options: vec!["make".into(), "do".into(), "take".into(), "have".into()],
            correct_option: "make".into(),
            pt_br_hint: "Colocação fixa em inglês para 'tomar uma decisão'.".into(),
            explanation_pt: "Em inglês, a colocação natural é 'make a decision' (não 'do a decision').".into(),
        },
        PlacementProbe {
            probe_id: "pl-a2-04".into(),
            rank_band: "A2 (501-1500)".into(),
            skill_code: "en.lexical.high_frequency".into(),
            difficulty_b: -0.30,
            discrimination_a: 1.5,
            prompt_en: "Avoid the false cognate (PT-BR 'parentes'):".into(),
            sentence_en: "My ___ live in another city, so we visit them at Christmas.".into(),
            options: vec!["relatives".into(), "parents".into(), "pretends".into(), "supports".into()],
            correct_option: "relatives".into(),
            pt_br_hint: "'Parents' significa apenas pai e mãe; 'parentes' em geral é outra palavra.".into(),
            explanation_pt: "'Relatives' significa parentes; 'parents' significa exclusivamente pais (pai e mãe).".into(),
        },
        PlacementProbe {
            probe_id: "pl-a2-05".into(),
            rank_band: "A2 (501-1500)".into(),
            skill_code: "en.lexical.collocations".into(),
            difficulty_b: -0.15,
            discrimination_a: 1.4,
            prompt_en: "Choose the right verb for transportation:".into(),
            sentence_en: "Hurry up, or we will ___ the last train!".into(),
            options: vec!["miss".into(), "lose".into(), "drop".into(), "fail".into()],
            correct_option: "miss".into(),
            pt_br_hint: "Perder transporte ou compromisso usa um verbo diferente de perder um objeto.".into(),
            explanation_pt: "Usamos 'miss' para transporte/compromissos ('miss the train') e 'lose' para objetos/jogos.".into(),
        },
        PlacementProbe {
            probe_id: "pl-a2-06".into(),
            rank_band: "A2 (501-1500)".into(),
            skill_code: "en.grammar.prepositions".into(),
            difficulty_b: -0.05,
            discrimination_a: 1.45,
            prompt_en: "Choose the natural preposition with 'depend':".into(),
            sentence_en: "Our launch date depends ___ the final QA review.".into(),
            options: vec!["on".into(), "of".into(), "from".into(), "in".into()],
            correct_option: "on".into(),
            pt_br_hint: "Em PT-BR dizemos 'depender de', mas em inglês a preposição muda.".into(),
            explanation_pt: "Em inglês dizemos sempre 'depend on' (nunca 'depend of').".into(),
        },
        // --- B1 (ranks 1501-3000, b: 0.15 .. 1.00) ---
        PlacementProbe {
            probe_id: "pl-b1-01".into(),
            rank_band: "B1 (1501-3000)".into(),
            skill_code: "en.lexical.high_frequency".into(),
            difficulty_b: 0.15,
            discrimination_a: 1.55,
            prompt_en: "Choose the word meaning 'atualmente' (nowadays):".into(),
            sentence_en: "She is ___ leading the mobile engineering team.".into(),
            options: vec!["currently".into(), "actually".into(), "eventually".into(), "lately".into()],
            correct_option: "currently".into(),
            pt_br_hint: "'Actually' significa 'na verdade', não 'atualmente'.".into(),
            explanation_pt: "'Currently' significa atualmente; 'actually' é falso cognato e significa 'na verdade'.".into(),
        },
        PlacementProbe {
            probe_id: "pl-b1-02".into(),
            rank_band: "B1 (1501-3000)".into(),
            skill_code: "en.lexical.collocations".into(),
            difficulty_b: 0.35,
            discrimination_a: 1.45,
            prompt_en: "Distinguish 'borrow' vs 'lend':".into(),
            sentence_en: "Could you ___ me your charger for ten minutes?".into(),
            options: vec!["lend".into(), "borrow".into(), "rent".into(), "owe".into()],
            correct_option: "lend".into(),
            pt_br_hint: "Dar emprestado a alguém ('lend') vs pegar emprestado ('borrow').".into(),
            explanation_pt: "Quem entrega o objeto empresta ('lend someone something'); quem recebe usa 'borrow'.".into(),
        },
        PlacementProbe {
            probe_id: "pl-b1-03".into(),
            rank_band: "B1 (1501-3000)".into(),
            skill_code: "en.writing.connected_sentences".into(),
            difficulty_b: 0.50,
            discrimination_a: 1.4,
            prompt_en: "Choose the natural negative without double negation:".into(),
            sentence_en: "I didn't see ___ unusual in the server logs.".into(),
            options: vec!["anything".into(), "nothing".into(), "none".into(), "nowhere".into()],
            correct_option: "anything".into(),
            pt_br_hint: "Com 'didn't', o inglês evita dupla negação.".into(),
            explanation_pt: "Após verbo negativo ('didn't'), use 'anything' em vez de 'nothing'.".into(),
        },
        PlacementProbe {
            probe_id: "pl-b1-04".into(),
            rank_band: "B1 (1501-3000)".into(),
            skill_code: "en.lexical.collocations".into(),
            difficulty_b: 0.65,
            discrimination_a: 1.5,
            prompt_en: "Choose the natural phrasal verb:".into(),
            sentence_en: "We are looking forward ___ your feedback next week.".into(),
            options: vec!["to receiving".into(), "to receive".into(), "for receiving".into(), "at receive".into()],
            correct_option: "to receiving".into(),
            pt_br_hint: "Em 'look forward to', o 'to' é preposição e pede verbo com -ing.".into(),
            explanation_pt: "'Look forward to' é seguido de substantivo ou gerúndio (-ing): 'to receiving'.".into(),
        },
        PlacementProbe {
            probe_id: "pl-b1-05".into(),
            rank_band: "B1 (1501-3000)".into(),
            skill_code: "en.lexical.high_frequency".into(),
            difficulty_b: 0.80,
            discrimination_a: 1.55,
            prompt_en: "Choose the verb meaning 'pretender / ter intenção':".into(),
            sentence_en: "They ___ to expand into Latin America next year.".into(),
            options: vec!["intend".into(), "pretend".into(), "attend".into(), "extend".into()],
            correct_option: "intend".into(),
            pt_br_hint: "'Pretend' significa 'fingir'!".into(),
            explanation_pt: "'Intend' significa pretender/ter intenção; 'pretend' é falso cognato e significa fingir.".into(),
        },
        PlacementProbe {
            probe_id: "pl-b1-06".into(),
            rank_band: "B1 (1501-3000)".into(),
            skill_code: "en.lexical.collocations".into(),
            difficulty_b: 0.95,
            discrimination_a: 1.45,
            prompt_en: "Distinguish 'remember' vs 'remind':".into(),
            sentence_en: "Please ___ me to send the invoice before 5 p.m.".into(),
            options: vec!["remind".into(), "remember".into(), "recall".into(), "memo".into()],
            correct_option: "remind".into(),
            pt_br_hint: "Fazer outra pessoa lembrar usa 'remind', não 'remember'.".into(),
            explanation_pt: "'Remind someone to...' significa lembrar outra pessoa; 'remember' é lembrar por conta própria.".into(),
        },
        // --- B2 (ranks 3001-5000, b: 1.15 .. 2.15) ---
        PlacementProbe {
            probe_id: "pl-b2-01".into(),
            rank_band: "B2 (3001-5000)".into(),
            skill_code: "en.writing.connected_sentences".into(),
            difficulty_b: 1.15,
            discrimination_a: 1.5,
            prompt_en: "Select the accurate concessive connector:".into(),
            sentence_en: "___ the tight deadline, the team delivered a clean release.".into(),
            options: vec!["Despite".into(), "Although".into(), "Even though".into(), "However".into()],
            correct_option: "Despite".into(),
            pt_br_hint: "Observe que logo depois vem um sintagma nominal ('the tight deadline'), não uma oração.".into(),
            explanation_pt: "'Despite' é preposição e precede substantivo/gerúndio; 'Although' exige sujeito + verbo.".into(),
        },
        PlacementProbe {
            probe_id: "pl-b2-02".into(),
            rank_band: "B2 (3001-5000)".into(),
            skill_code: "en.lexical.high_frequency".into(),
            difficulty_b: 1.35,
            discrimination_a: 1.55,
            prompt_en: "Choose the precise verb for 'perceber / dar-se conta':".into(),
            sentence_en: "I didn't ___ how costly the migration would be until we benchmarked it.".into(),
            options: vec!["realize".into(), "achieve".into(), "accomplish".into(), "attend".into()],
            correct_option: "realize".into(),
            pt_br_hint: "'Realize' normalmente significa perceber/dar-se conta, não 'realizar um evento'.".into(),
            explanation_pt: "'Realize' expressa dar-se conta; para realizar/alcançar metas usamos 'achieve' ou 'carry out'.".into(),
        },
        PlacementProbe {
            probe_id: "pl-b2-03".into(),
            rank_band: "B2 (3001-5000)".into(),
            skill_code: "en.grammar.past_simple".into(),
            difficulty_b: 1.55,
            discrimination_a: 1.6,
            prompt_en: "Complete the third conditional:".into(),
            sentence_en: "If we ___ the alert earlier, we would have prevented the outage.".into(),
            options: vec!["had noticed".into(), "noticed".into(), "would notice".into(), "have noticed".into()],
            correct_option: "had noticed".into(),
            pt_br_hint: "Condicional irreal no passado: 'If + Past Perfect, would have + particípio'.".into(),
            explanation_pt: "Na 3ª condicional, a cláusula com 'if' usa Past Perfect ('had noticed').".into(),
        },
        PlacementProbe {
            probe_id: "pl-b2-04".into(),
            rank_band: "B2 (3001-5000)".into(),
            skill_code: "en.lexical.collocations".into(),
            difficulty_b: 1.75,
            discrimination_a: 1.55,
            prompt_en: "Choose the idiomatic workplace verb:".into(),
            sentence_en: "Let's ___ the root cause before deploying a hotfix.".into(),
            options: vec!["narrow down".into(), "bring up".into(), "put off".into(), "run into".into()],
            correct_option: "narrow down".into(),
            pt_br_hint: "Reduzir possibilidades até isolar a causa exata.".into(),
            explanation_pt: "'Narrow down' significa afunilar/isolar possibilidades até encontrar a causa raiz.".into(),
        },
        PlacementProbe {
            probe_id: "pl-b2-05".into(),
            rank_band: "B2 (3001-5000)".into(),
            skill_code: "en.writing.connected_sentences".into(),
            difficulty_b: 1.95,
            discrimination_a: 1.6,
            prompt_en: "Choose the natural formal inversion:".into(),
            sentence_en: "Not only ___ latency drop, but throughput also doubled.".into(),
            options: vec!["did".into(), "was".into(), "has".into(), "it did".into()],
            correct_option: "did".into(),
            pt_br_hint: "Quando 'Not only' inicia a frase, há inversão auxiliar + sujeito.".into(),
            explanation_pt: "Após 'Not only' no início da oração, inverte-se auxiliar e sujeito: 'Not only did latency drop...'.".into(),
        },
        PlacementProbe {
            probe_id: "pl-b2-06".into(),
            rank_band: "B2 (3001-5000)".into(),
            skill_code: "en.lexical.high_frequency".into(),
            difficulty_b: 2.15,
            discrimination_a: 1.65,
            prompt_en: "Select the accurate B2 verb for 'mitigar / aliviar':".into(),
            sentence_en: "Caching static assets helped ___ the peak load on our database.".into(),
            options: vec!["alleviate".into(), "aggravate".into(), "allocate".into(), "assert".into()],
            correct_option: "alleviate".into(),
            pt_br_hint: "Verbo formal para aliviar ou reduzir uma carga/pressão.".into(),
            explanation_pt: "'Alleviate' significa aliviar/reduzir pressão ou impacto ('alleviate the load').".into(),
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_bank_has_24_calibrated_probes_spanning_a1_to_b2() {
        let bank = PlacementBank::default_bank();
        assert_eq!(bank.probes().len(), 24);
        assert!(bank.probes().iter().any(|p| p.rank_band.starts_with("A1")));
        assert!(bank.probes().iter().any(|p| p.rank_band.starts_with("A2")));
        assert!(bank.probes().iter().any(|p| p.rank_band.starts_with("B1")));
        assert!(bank.probes().iter().any(|p| p.rank_band.starts_with("B2")));
        for p in bank.probes() {
            assert_eq!(p.options.len(), 4);
            assert!(p.options.contains(&p.correct_option));
            assert!(p.discrimination_a > 0.5);
        }
    }

    #[test]
    fn adaptive_engine_converges_up_for_strong_learner_and_down_for_beginner() {
        let bank = PlacementBank::default_bank();

        // Strong learner gets all 10 right -> B2
        let mut strong = PlacementState::new();
        while let Some(probe) = strong.next_probe(&bank).cloned() {
            let rec = strong
                .record_answer(&bank, &probe.probe_id, &probe.correct_option)
                .unwrap();
            assert!(rec.correct);
        }
        assert!(strong.is_complete());
        assert_eq!(strong.answers.len(), DEFAULT_PLACEMENT_LENGTH);
        let strong_summary = strong.summarize_placement();
        assert_eq!(strong_summary.estimated_cefr, "B2");
        assert_eq!(strong_summary.recommended_rank_floor, 3000);
        assert!(strong.theta > 1.05);
        assert!(strong.se < 0.85);
        assert!(strong_summary.weakest_domains.is_empty());

        // Beginner gets all 10 wrong -> A1
        let mut beginner = PlacementState::new();
        while let Some(probe) = beginner.next_probe(&bank).cloned() {
            let wrong = probe
                .options
                .iter()
                .find(|opt| *opt != &probe.correct_option)
                .unwrap()
                .clone();
            let rec = beginner.record_answer(&bank, &probe.probe_id, &wrong).unwrap();
            assert!(!rec.correct);
        }
        assert!(beginner.is_complete());
        let beg_summary = beginner.summarize_placement();
        assert_eq!(beg_summary.estimated_cefr, "A1");
        assert_eq!(beg_summary.recommended_rank_floor, 1);
        assert_eq!(beg_summary.words_marked_familiar, 0);
        assert!(beginner.theta < -0.75);
        assert!(!beg_summary.weakest_domains.is_empty());
    }
}
