//! Concreteness Fading stage resolver, deterministic (<5ms) answer evaluator,
//! progressive non-spoiler hints, `Why?` storyboard generator, and ASR word alignment.

use crate::contrastive::{detect_l1_interference, L1InterferenceHit};
use crate::fsrs::{derive_rating, Rating};
use serde::{Deserialize, Serialize};
use unicode_normalization::UnicodeNormalization;

/// 4-stage Concreteness Fading progression driven by FSRS stability `S`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FadingStage {
    /// `S < 2.0`: high-support recognition.
    Stage1Recognition,
    /// `2.0 <= S < 10.0`: guided contextual cloze.
    Stage2GuidedCloze,
    /// `10.0 <= S < 30.0`: listening-first cloze.
    Stage3ListeningCloze,
    /// `S >= 30.0`: independent production & transfer.
    Stage4ProductionTransfer,
}

impl FadingStage {
    pub fn as_card_type(self) -> &'static str {
        match self {
            FadingStage::Stage1Recognition => "recognition",
            FadingStage::Stage2GuidedCloze => "cloze",
            FadingStage::Stage3ListeningCloze => "listening",
            FadingStage::Stage4ProductionTransfer => "recall",
        }
    }
}

/// Resolves the learner's Concreteness Fading stage from FSRS stability `S`,
/// honoring an explicit mode override when provided.
pub fn resolve_fading_stage(stability: f64, mode_override: Option<FadingStage>) -> FadingStage {
    if let Some(override_stage) = mode_override {
        return override_stage;
    }
    if stability < 2.0 {
        FadingStage::Stage1Recognition
    } else if stability < 10.0 {
        FadingStage::Stage2GuidedCloze
    } else if stability < 30.0 {
        FadingStage::Stage3ListeningCloze
    } else {
        FadingStage::Stage4ProductionTransfer
    }
}

/// Brilliant-style non-punitive per-constraint check (`✓` / `×`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConstraintCheck {
    pub label: String,
    pub passed: bool,
    pub detail: String,
}

/// Progressive non-spoiler hint for guided recovery.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProgressiveHint {
    pub level: u8,
    pub text: String,
    pub reveals_answer: bool,
}

/// Single step in a 2-3 step `Why?` visual storyboard.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StoryboardStep {
    pub step: u8,
    pub title: String,
    pub visual_cue: String,
    pub explanation_pt: String,
}

/// Input payload for deterministic answer evaluation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EvaluationInput {
    pub expected: String,
    pub response: String,
    pub full_sentence_en: Option<String>,
    pub pt_br_gloss: Option<String>,
    pub attempt_number: u32,
    pub support_used: bool,
    pub latency_ms: u64,
}

/// Structured result of deterministic answer evaluation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EvaluationResult {
    pub accepted: bool,
    pub exact_match: bool,
    pub score: f64,
    pub edit_distance: usize,
    pub normalized_expected: String,
    pub normalized_response: String,
    pub feedback: String,
    pub constraints: Vec<ConstraintCheck>,
    pub hint: Option<ProgressiveHint>,
    pub storyboard: Vec<StoryboardStep>,
    pub suggested_rating: Rating,
    pub l1_trap: Option<L1InterferenceHit>,
}

/// Normalizes English text: NFKC, lowercase, contraction expansion, punctuation stripping,
/// and whitespace collapsing.
pub fn normalize_english(input: &str) -> String {
    let normalized: String = input
        .nfkc()
        .collect::<String>()
        .replace(['\u{2019}', '\u{2018}', '`'], "'")
        .to_ascii_lowercase();

    let mut expanded_tokens = Vec::new();
    for raw in normalized.split_whitespace() {
        let trimmed = raw.trim_matches(|c: char| !c.is_alphanumeric() && c != '\'');
        if trimmed.is_empty() {
            continue;
        }
        let expanded = expand_contraction(trimmed);
        for part in expanded.split_whitespace() {
            let clean: String = part.chars().filter(|c| c.is_alphanumeric()).collect();
            if !clean.is_empty() {
                expanded_tokens.push(clean);
            }
        }
    }

    expanded_tokens.join(" ")
}

fn expand_contraction(token: &str) -> &str {
    match token {
        "i'm" => "i am",
        "you're" => "you are",
        "we're" => "we are",
        "they're" => "they are",
        "he's" => "he is",
        "she's" => "she is",
        "it's" => "it is",
        "that's" => "that is",
        "there's" => "there is",
        "what's" => "what is",
        "who's" => "who is",
        "let's" => "let us",
        "i've" => "i have",
        "you've" => "you have",
        "we've" => "we have",
        "they've" => "they have",
        "i'll" => "i will",
        "you'll" => "you will",
        "we'll" => "we will",
        "they'll" => "they will",
        "he'll" => "he will",
        "she'll" => "she will",
        "i'd" => "i would",
        "you'd" => "you would",
        "we'd" => "we would",
        "they'd" => "they would",
        "don't" => "do not",
        "doesn't" => "does not",
        "didn't" => "did not",
        "can't" | "cannot" => "can not",
        "won't" => "will not",
        "isn't" => "is not",
        "aren't" => "are not",
        "wasn't" => "was not",
        "weren't" => "were not",
        "haven't" => "have not",
        "hasn't" => "has not",
        "hadn't" => "had not",
        "wouldn't" => "would not",
        "couldn't" => "could not",
        "shouldn't" => "should not",
        "mustn't" => "must not",
        other => other,
    }
}

/// Computes optimal string alignment (Damerau-Levenshtein) distance over Unicode scalar values.
pub fn damerau_levenshtein(a: &str, b: &str) -> usize {
    let a_chars: Vec<char> = a.chars().collect();
    let b_chars: Vec<char> = b.chars().collect();
    let n = a_chars.len();
    let m = b_chars.len();

    if n == 0 {
        return m;
    }
    if m == 0 {
        return n;
    }

    let mut dp = vec![vec![0usize; m + 1]; n + 1];
    for (i, row) in dp.iter_mut().enumerate().take(n + 1) {
        row[0] = i;
    }
    for (j, cell) in dp[0].iter_mut().enumerate().take(m + 1) {
        *cell = j;
    }

    for i in 1..=n {
        for j in 1..=m {
            let cost = usize::from(a_chars[i - 1] != b_chars[j - 1]);
            let deletion = dp[i - 1][j] + 1;
            let insertion = dp[i][j - 1] + 1;
            let substitution = dp[i - 1][j - 1] + cost;
            let mut best = deletion.min(insertion).min(substitution);

            if i > 1
                && j > 1
                && a_chars[i - 1] == b_chars[j - 2]
                && a_chars[i - 2] == b_chars[j - 1]
            {
                best = best.min(dp[i - 2][j - 2] + 1);
            }
            dp[i][j] = best;
        }
    }

    dp[n][m]
}

/// Generates a non-spoiler progressive hint for attempt 1..=3.
pub fn build_progressive_hint(
    expected: &str,
    pt_br_gloss: Option<&str>,
    attempt_number: u32,
) -> ProgressiveHint {
    let trimmed = expected.trim();
    let chars: Vec<char> = trimmed.chars().collect();
    let level = attempt_number.clamp(1, 3) as u8;

    match level {
        1 => {
            let gloss_part = pt_br_gloss
                .filter(|g| !g.trim().is_empty())
                .map(|g| format!("Sentido em PT-BR: \"{}\". ", g.trim()))
                .unwrap_or_default();
            ProgressiveHint {
                level: 1,
                text: format!("{gloss_part}A resposta tem {} letras.", chars.len()),
                reveals_answer: false,
            }
        }
        2 => {
            let masked = if chars.len() <= 2 {
                format!("{} _", chars.first().copied().unwrap_or('_'))
            } else {
                let first = chars[0];
                let underscores = vec!["_"; chars.len() - 1].join(" ");
                format!("{first} {underscores}")
            };
            ProgressiveHint {
                level: 2,
                text: format!("Começa com \"{masked}\"."),
                reveals_answer: false,
            }
        }
        _ => {
            let masked = if chars.len() <= 2 {
                format!("{} _", chars.first().copied().unwrap_or('_'))
            } else {
                let first = chars[0];
                let last = chars[chars.len() - 1];
                let middle = vec!["_"; chars.len() - 2].join(" ");
                format!("{first} {middle} {last}")
            };
            ProgressiveHint {
                level: 3,
                text: format!("Estrutura da palavra: \"{masked}\"."),
                reveals_answer: false,
            }
        }
    }
}

/// Generates a 2-3 step `Why?` visual storyboard explaining the target word in context.
pub fn build_why_storyboard(
    expected: &str,
    full_sentence_en: Option<&str>,
    pt_br_gloss: Option<&str>,
) -> Vec<StoryboardStep> {
    let gloss = pt_br_gloss
        .filter(|g| !g.trim().is_empty())
        .unwrap_or("significado principal no contexto");
    let mut steps = vec![
        StoryboardStep {
            step: 1,
            title: "Núcleo de sentido".to_string(),
            visual_cue: format!("[{expected}] -> {gloss}"),
            explanation_pt: format!(
                "\"{expected}\" carrega a ideia de \"{gloss}\" nesta expressão."
            ),
        },
        StoryboardStep {
            step: 2,
            title: "Encaixe na frase".to_string(),
            visual_cue: full_sentence_en
                .filter(|s| !s.trim().is_empty())
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("... {expected} ...")),
            explanation_pt: "Observe quais palavras vêm antes e depois para fixar o bloco natural."
                .to_string(),
        },
    ];

    if expected.split_whitespace().count() > 1 || expected.chars().count() >= 6 {
        steps.push(StoryboardStep {
            step: 3,
            title: "Recuperação ativa".to_string(),
            visual_cue: format!("Diga em voz alta: \"{expected}\""),
            explanation_pt:
                "Reproduzir a palavra em voz alta dentro da frase reforça a memória de longo prazo."
                    .to_string(),
        });
    }

    steps
}

/// Deterministically evaluates a learner's text answer in `< 5ms`.
pub fn evaluate_answer(input: &EvaluationInput) -> EvaluationResult {
    let norm_expected = normalize_english(&input.expected);
    let norm_response = normalize_english(&input.response);
    let edit_distance = damerau_levenshtein(&norm_expected, &norm_response);
    let max_len = norm_expected.chars().count().max(1);
    let exact_match = !norm_expected.is_empty() && norm_expected == norm_response;

    // Allow 1 small typo on words with >= 5 characters.
    let near_match = !exact_match && norm_expected.chars().count() >= 5 && edit_distance == 1;
    let accepted = exact_match || near_match;

    let score = if norm_expected.is_empty() {
        0.0
    } else if exact_match {
        1.0
    } else {
        (1.0 - (edit_distance as f64 / max_len as f64)).clamp(0.0, 1.0)
    };

    let expected_words: Vec<&str> = norm_expected.split_whitespace().collect();
    let response_words: Vec<&str> = norm_response.split_whitespace().collect();

    let mut constraints = Vec::with_capacity(3);
    constraints.push(ConstraintCheck {
        label: "Resposta preenchida".to_string(),
        passed: !norm_response.is_empty(),
        detail: if norm_response.is_empty() {
            "Digite sua tentativa antes de verificar.".to_string()
        } else {
            "Tentativa registrada.".to_string()
        },
    });
    constraints.push(ConstraintCheck {
        label: "Número de palavras".to_string(),
        passed: expected_words.len() == response_words.len(),
        detail: format!(
            "Esperado: {} palavra(s); recebido: {}.",
            expected_words.len(),
            response_words.len()
        ),
    });
    constraints.push(ConstraintCheck {
        label: "Forma ortográfica".to_string(),
        passed: accepted,
        detail: if exact_match {
            "Correspondência exata.".to_string()
        } else if near_match {
            "Aceito com 1 pequeno deslize de digitação.".to_string()
        } else {
            format!("Distância de edição: {edit_distance}.")
        },
    });

    let feedback = if exact_match {
        "Exact match.".to_string()
    } else if near_match {
        format!(
            "Almost exact (1 typo). Expected \"{}\".",
            input.expected.trim()
        )
    } else if norm_response.is_empty() {
        "No answer provided yet. Try using the first hint.".to_string()
    } else {
        "Not quite yet — check the amber hints and try again.".to_string()
    };

    let hint = if accepted {
        None
    } else {
        Some(build_progressive_hint(
            &input.expected,
            input.pt_br_gloss.as_deref(),
            input.attempt_number.max(1),
        ))
    };

    let storyboard = build_why_storyboard(
        input.expected.trim(),
        input.full_sentence_en.as_deref(),
        input.pt_br_gloss.as_deref(),
    );

    let first_try_correct = accepted && input.attempt_number <= 1 && exact_match;
    let suggested_rating = derive_rating(
        first_try_correct,
        input.support_used,
        input.attempt_number.max(1),
        input.latency_ms,
    );

    let l1_trap = if exact_match {
        None
    } else {
        detect_l1_interference(
            &input.response,
            &input.expected,
            input.full_sentence_en.as_deref(),
        )
    };

    EvaluationResult {
        accepted,
        exact_match,
        score,
        edit_distance,
        normalized_expected: norm_expected,
        normalized_response: norm_response,
        feedback,
        constraints,
        hint,
        storyboard,
        suggested_rating,
        l1_trap,
    }
}

/// Builds deterministically shuffled, non-spoiler syntax tiles from an English sentence.
pub fn build_chunk_tiles(sentence: &str, seed: u64) -> Vec<String> {
    let raw_tokens: Vec<String> = sentence
        .split_whitespace()
        .map(|tok| tok.trim_matches(|c: char| matches!(c, '.' | '!' | '?' | ',' | ';' | ':' | '"')))
        .filter(|tok| !tok.is_empty())
        .map(String::from)
        .collect();

    if raw_tokens.len() <= 1 {
        return raw_tokens;
    }

    // For longer sentences (> 8 words), pair short adjacent function words so tile count stays ergonomic.
    let mut tiles: Vec<String> = if raw_tokens.len() > 8 {
        let mut grouped = Vec::new();
        let mut i = 0;
        while i < raw_tokens.len() {
            if i + 1 < raw_tokens.len()
                && raw_tokens[i].len() <= 3
                && raw_tokens[i + 1].len() <= 5
            {
                grouped.push(format!("{} {}", raw_tokens[i], raw_tokens[i + 1]));
                i += 2;
            } else {
                grouped.push(raw_tokens[i].clone());
                i += 1;
            }
        }
        grouped
    } else {
        raw_tokens
    };

    let original = tiles.clone();
    let mut state = seed ^ 0xA076_1D64_78BD_642F;
    let next_u64 = |s: &mut u64| -> u64 {
        *s = s.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = *s;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    };

    for i in (1..tiles.len()).rev() {
        let j = (next_u64(&mut state) as usize) % (i + 1);
        tiles.swap(i, j);
    }

    // Guarantee non-spoiler order when at least two distinct tiles exist.
    if tiles == original && tiles.iter().any(|t| t != &tiles[0]) {
        tiles.rotate_left(1);
    }

    tiles
}

/// Evaluates a Syntax Tile Assembly response against the expected English sentence.
pub fn evaluate_chunk_assembly(
    expected: &str,
    response: &str,
    attempt: u32,
    support_used: bool,
    latency_ms: u64,
) -> EvaluationResult {
    let mut result = evaluate_answer(&EvaluationInput {
        expected: expected.to_string(),
        response: response.to_string(),
        full_sentence_en: Some(expected.to_string()),
        pt_br_gloss: None,
        attempt_number: attempt,
        support_used,
        latency_ms,
    });

    if !result.accepted {
        let mut exp_sorted: Vec<&str> = result.normalized_expected.split_whitespace().collect();
        let mut resp_sorted: Vec<&str> = result.normalized_response.split_whitespace().collect();
        exp_sorted.sort_unstable();
        resp_sorted.sort_unstable();
        if !exp_sorted.is_empty() && exp_sorted == resp_sorted {
            result.feedback =
                "All words are present, but the English word order needs adjustment.".to_string();
            result.constraints.push(ConstraintCheck {
                label: "Ordem dos blocos".to_string(),
                passed: false,
                detail: "Todas as palavras estão corretas; reorganize a ordem sintática.".to_string(),
            });
        }
    }

    result
}

/// Per-word alignment status between expected text and ASR transcript.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WordAlignmentStatus {
    Matched,
    Missing,
    Substituted,
    Extra,
}

/// Single aligned word pair from ASR alignment.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlignedWord {
    pub expected: Option<String>,
    pub actual: Option<String>,
    pub status: WordAlignmentStatus,
}

/// Result of deterministic ASR word alignment.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SpokenAlignmentResult {
    /// Word-level recognition clarity in `[0.0, 1.0]`.
    pub recognition_clarity: f64,
    /// Word Error Rate `(S + D + I) / N`.
    pub wer: f64,
    /// Character Error Rate over normalized strings.
    pub cer: f64,
    pub words: Vec<AlignedWord>,
    /// Honest disclaimer clarifying this is ASR word alignment, not phonetic grading.
    pub disclaimer: String,
}

/// Honest non-phonetic disclaimer text.
pub const ASR_NON_PHONETIC_DISCLAIMER: &str = "Esta métrica mede clareza de reconhecimento de palavras via transcrição automática (ASR), e não uma avaliação fonética ou de sotaque.";

/// Deterministically aligns an expected English sentence against an ASR transcript.
pub fn align_spoken_words(expected: &str, transcript: &str) -> SpokenAlignmentResult {
    let norm_exp = normalize_english(expected);
    let norm_tr = normalize_english(transcript);

    let exp_words: Vec<&str> = norm_exp.split_whitespace().collect();
    let tr_words: Vec<&str> = norm_tr.split_whitespace().collect();

    let n = exp_words.len();
    let m = tr_words.len();

    let mut dp = vec![vec![0usize; m + 1]; n + 1];
    for (i, row) in dp.iter_mut().enumerate().take(n + 1) {
        row[0] = i;
    }
    for (j, cell) in dp[0].iter_mut().enumerate().take(m + 1) {
        *cell = j;
    }

    for i in 1..=n {
        for j in 1..=m {
            let sub_cost = usize::from(exp_words[i - 1] != tr_words[j - 1]);
            dp[i][j] = (dp[i - 1][j] + 1)
                .min(dp[i][j - 1] + 1)
                .min(dp[i - 1][j - 1] + sub_cost);
        }
    }

    // Backtrack alignment
    let mut aligned = Vec::new();
    let mut i = n;
    let mut j = m;
    while i > 0 || j > 0 {
        if i > 0 && j > 0 {
            let sub_cost = usize::from(exp_words[i - 1] != tr_words[j - 1]);
            if dp[i][j] == dp[i - 1][j - 1] + sub_cost {
                aligned.push(AlignedWord {
                    expected: Some(exp_words[i - 1].to_string()),
                    actual: Some(tr_words[j - 1].to_string()),
                    status: if sub_cost == 0 {
                        WordAlignmentStatus::Matched
                    } else {
                        WordAlignmentStatus::Substituted
                    },
                });
                i -= 1;
                j -= 1;
                continue;
            }
        }
        if i > 0 && dp[i][j] == dp[i - 1][j] + 1 {
            aligned.push(AlignedWord {
                expected: Some(exp_words[i - 1].to_string()),
                actual: None,
                status: WordAlignmentStatus::Missing,
            });
            i -= 1;
        } else {
            aligned.push(AlignedWord {
                expected: None,
                actual: Some(tr_words[j - 1].to_string()),
                status: WordAlignmentStatus::Extra,
            });
            j -= 1;
        }
    }
    aligned.reverse();

    let edits = dp[n][m];
    let wer = if n == 0 {
        if m == 0 { 0.0 } else { 1.0 }
    } else {
        edits as f64 / n as f64
    };

    let char_edits = damerau_levenshtein(&norm_exp, &norm_tr);
    let exp_chars = norm_exp.chars().count();
    let cer = if exp_chars == 0 {
        if norm_tr.is_empty() { 0.0 } else { 1.0 }
    } else {
        char_edits as f64 / exp_chars as f64
    };

    let recognition_clarity = (1.0 - wer).clamp(0.0, 1.0);

    SpokenAlignmentResult {
        recognition_clarity,
        wer,
        cer,
        words: aligned,
        disclaimer: ASR_NON_PHONETIC_DISCLAIMER.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn concreteness_fading_thresholds_and_override() {
        assert_eq!(
            resolve_fading_stage(0.0, None),
            FadingStage::Stage1Recognition
        );
        assert_eq!(
            resolve_fading_stage(1.99, None),
            FadingStage::Stage1Recognition
        );
        assert_eq!(
            resolve_fading_stage(2.0, None),
            FadingStage::Stage2GuidedCloze
        );
        assert_eq!(
            resolve_fading_stage(9.99, None),
            FadingStage::Stage2GuidedCloze
        );
        assert_eq!(
            resolve_fading_stage(10.0, None),
            FadingStage::Stage3ListeningCloze
        );
        assert_eq!(
            resolve_fading_stage(29.99, None),
            FadingStage::Stage3ListeningCloze
        );
        assert_eq!(
            resolve_fading_stage(30.0, None),
            FadingStage::Stage4ProductionTransfer
        );
        assert_eq!(
            resolve_fading_stage(0.5, Some(FadingStage::Stage4ProductionTransfer)),
            FadingStage::Stage4ProductionTransfer
        );
    }

    #[test]
    fn normalization_expands_contractions_and_strips_punctuation() {
        assert_eq!(
            normalize_english("Let's check the schedule!"),
            "let us check the schedule"
        );
        assert_eq!(normalize_english("Don’t worry."), "do not worry");
    }

    #[test]
    fn evaluation_accepts_exact_and_near_match_and_guides_on_miss() {
        let exact = evaluate_answer(&EvaluationInput {
            expected: "schedule".to_string(),
            response: "Schedule!".to_string(),
            full_sentence_en: Some("Let's check the schedule.".to_string()),
            pt_br_gloss: Some("agenda / cronograma".to_string()),
            attempt_number: 1,
            support_used: false,
            latency_ms: 2100,
        });
        assert!(exact.accepted);
        assert!(exact.exact_match);
        assert_eq!(exact.suggested_rating, Rating::Easy);
        assert!(exact.hint.is_none());
        assert!(exact.storyboard.len() >= 2);

        let typo = evaluate_answer(&EvaluationInput {
            expected: "schedule".to_string(),
            response: "scheduel".to_string(), // transposition -> DL distance 1
            full_sentence_en: None,
            pt_br_gloss: Some("agenda".to_string()),
            attempt_number: 1,
            support_used: false,
            latency_ms: 3500,
        });
        assert!(typo.accepted);
        assert!(!typo.exact_match);
        assert_eq!(typo.edit_distance, 1);

        let miss = evaluate_answer(&EvaluationInput {
            expected: "schedule".to_string(),
            response: "meeting".to_string(),
            full_sentence_en: None,
            pt_br_gloss: Some("agenda".to_string()),
            attempt_number: 1,
            support_used: true,
            latency_ms: 4000,
        });
        assert!(!miss.accepted);
        let hint = miss.hint.expect("hint must be present on miss");
        assert!(!hint.reveals_answer);
        assert!(!hint.text.to_ascii_lowercase().contains("schedule"));
        assert_eq!(miss.suggested_rating, Rating::Again);
    }

    #[test]
    fn spoken_word_alignment_detects_all_statuses_and_includes_disclaimer() {
        let res = align_spoken_words(
            "check the big schedule before the call",
            "check our schedule before the call please",
        );
        assert!(res.recognition_clarity > 0.0 && res.recognition_clarity < 1.0);
        assert!(res
            .words
            .iter()
            .any(|w| w.status == WordAlignmentStatus::Matched));
        assert!(res
            .words
            .iter()
            .any(|w| w.status == WordAlignmentStatus::Substituted));
        assert!(res
            .words
            .iter()
            .any(|w| w.status == WordAlignmentStatus::Missing));
        assert!(res
            .words
            .iter()
            .any(|w| w.status == WordAlignmentStatus::Extra));
        assert!(res.disclaimer.contains("ASR"));
    }

    #[test]
    fn evaluator_populates_l1_trap_and_handles_chunk_tile_assembly() {
        let trapped = evaluate_answer(&EvaluationInput {
            expected: "currently".to_string(),
            response: "actually".to_string(),
            full_sentence_en: Some("She is currently leading the team.".to_string()),
            pt_br_gloss: Some("atualmente".to_string()),
            attempt_number: 1,
            support_used: false,
            latency_ms: 3000,
        });
        assert!(!trapped.accepted);
        let trap = trapped.l1_trap.expect("must detect PT-BR false cognate");
        assert_eq!(trap.id, "l1-fc-actually-currently");

        let sentence = "We look forward to your reply.";
        let tiles1 = build_chunk_tiles(sentence, 77);
        let tiles2 = build_chunk_tiles(sentence, 77);
        assert_eq!(tiles1, tiles2);
        assert_eq!(tiles1.len(), 6);
        assert_ne!(
            tiles1.join(" "),
            "We look forward to your reply"
        );

        let wrong_order = evaluate_chunk_assembly(
            sentence,
            "We forward look to your reply",
            1,
            false,
            4000,
        );
        assert!(!wrong_order.accepted);
        assert!(wrong_order.feedback.contains("order"));

        let right_order = evaluate_chunk_assembly(
            sentence,
            "We look forward to your reply",
            1,
            false,
            3200,
        );
        assert!(right_order.accepted);
        assert!(right_order.exact_match);
    }
}
