//! `i+1` English text tokenizer, coverage analyzer, and sentence boundary extractor
//! for 1-click sentence mining.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// Knowledge status of a word token relative to a learner's vocabulary.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TokenKnowledgeStatus {
    Known,
    Learning,
    Unknown,
}

/// Comprehensible input (`i+1`) difficulty band.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IPlusOneBand {
    /// `>= 98%` known/learning coverage.
    TooEasy,
    /// `90%..98%` known/learning coverage (sweet spot for acquisition).
    IdealIPlusOne,
    /// `80%..90%` coverage (challenging stretch).
    Stretch,
    /// `< 80%` coverage (too dense for fluent reading).
    TooHard,
}

/// Tokenized English word with byte offsets and knowledge status.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AnalyzedToken {
    pub surface: String,
    pub lemma: String,
    pub status: TokenKnowledgeStatus,
    pub start_byte: usize,
    pub end_byte: usize,
    pub sentence_index: usize,
}

/// Extracted sentence with byte offsets and unknown lemmas for 1-click mining.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExtractedSentence {
    pub index: usize,
    pub text_en: String,
    pub start_byte: usize,
    pub end_byte: usize,
    pub unknown_lemmas: Vec<String>,
}

/// Complete `i+1` coverage analysis for a reading passage.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ReadingAnalysis {
    pub total_words: usize,
    pub known_words: usize,
    pub learning_words: usize,
    pub unknown_words: usize,
    pub unique_unknown_lemmas: Vec<String>,
    /// Fraction of known + learning words (`0.0..=1.0`).
    pub known_ratio: f64,
    /// Comprehensibility percentage (`0.0..=100.0`).
    pub comprehensibility_pct: f64,
    /// Closeness to the `i+1` ideal (~94% known coverage), in `0.0..=1.0`.
    pub i_plus_one_score: f64,
    pub band: IPlusOneBand,
    pub tokens: Vec<AnalyzedToken>,
    pub sentences: Vec<ExtractedSentence>,
}

/// Extracts sentence spans `(start_byte, end_byte)` from an English passage.
pub fn extract_sentence_spans(text: &str) -> Vec<(usize, usize)> {
    let bytes = text.as_bytes();
    let len = bytes.len();
    let mut spans = Vec::new();
    let mut start = 0usize;

    while start < len && bytes[start].is_ascii_whitespace() {
        start += 1;
    }

    let mut i = start;
    while i < len {
        let ch = bytes[i];
        let is_terminal = ch == b'.' || ch == b'!' || ch == b'?';
        let is_newline_break = ch == b'\n' && i + 1 < len && bytes[i + 1] == b'\n';

        if is_terminal {
            let mut end = i + 1;
            // Include closing quotes/parentheses right after punctuation.
            while end < len && matches!(bytes[end], b'"' | b'\'' | b')' | b']') {
                end += 1;
            }
            let at_boundary = end >= len || bytes[end].is_ascii_whitespace();
            if at_boundary && end > start {
                spans.push((start, end));
                start = end;
                while start < len && bytes[start].is_ascii_whitespace() {
                    start += 1;
                }
                i = start;
                continue;
            }
        } else if is_newline_break {
            let trimmed_end = text[start..i].trim_end().len() + start;
            if trimmed_end > start {
                spans.push((start, trimmed_end));
            }
            start = i + 2;
            while start < len && bytes[start].is_ascii_whitespace() {
                start += 1;
            }
            i = start;
            continue;
        }
        i += 1;
    }

    if start < len {
        let trimmed_end = text[start..len].trim_end().len() + start;
        if trimmed_end > start {
            spans.push((start, trimmed_end));
        }
    }

    spans
}

/// Deterministic lightweight English lemmatizer for coverage lookup.
pub fn simple_lemma(word: &str) -> String {
    let w = word.to_ascii_lowercase();
    if w.len() <= 3 {
        return w;
    }
    if let Some(stem) = w.strip_suffix("ies") {
        if stem.len() >= 2 {
            return format!("{stem}y");
        }
    }
    if let Some(stem) = w.strip_suffix("ied") {
        if stem.len() >= 2 {
            return format!("{stem}y");
        }
    }
    if let Some(stem) = w.strip_suffix("ing") {
        if stem.len() >= 3 {
            let bytes = stem.as_bytes();
            if bytes.len() >= 2 && bytes[bytes.len() - 1] == bytes[bytes.len() - 2] {
                return stem[..stem.len() - 1].to_string();
            }
            return stem.to_string();
        }
    }
    if let Some(stem) = w.strip_suffix("ed") {
        if stem.len() >= 3 {
            let bytes = stem.as_bytes();
            if bytes.len() >= 2 && bytes[bytes.len() - 1] == bytes[bytes.len() - 2] {
                return stem[..stem.len() - 1].to_string();
            }
            return stem.to_string();
        }
    }
    if let Some(stem) = w.strip_suffix("es") {
        if stem.ends_with("sh")
            || stem.ends_with("ch")
            || stem.ends_with('x')
            || stem.ends_with('z')
            || stem.ends_with('s')
        {
            return stem.to_string();
        }
    }
    if let Some(stem) = w.strip_suffix('s') {
        if !w.ends_with("ss") && !w.ends_with("us") && !w.ends_with("is") && stem.len() >= 3 {
            return stem.to_string();
        }
    }
    w
}

/// Classifies `i+1` comprehensibility band from `known_ratio` (`0.0..=1.0`).
pub fn classify_i_plus_one_band(known_ratio: f64) -> IPlusOneBand {
    if known_ratio >= 0.98 {
        IPlusOneBand::TooEasy
    } else if known_ratio >= 0.90 {
        IPlusOneBand::IdealIPlusOne
    } else if known_ratio >= 0.80 {
        IPlusOneBand::Stretch
    } else {
        IPlusOneBand::TooHard
    }
}

/// Analyzes an English text against the learner's known and learning lemma sets.
pub fn analyze_reading_text(
    text: &str,
    known_lemmas: &HashSet<String>,
    learning_lemmas: &HashSet<String>,
) -> ReadingAnalysis {
    let sentence_spans = extract_sentence_spans(text);
    let mut tokens = Vec::new();
    let mut sentences = Vec::with_capacity(sentence_spans.len());

    let mut total_words = 0usize;
    let mut known_words = 0usize;
    let mut learning_words = 0usize;
    let mut unknown_words = 0usize;
    let mut unique_unknown_set = HashSet::new();
    let mut unique_unknown_lemmas = Vec::new();

    for (s_idx, &(s_start, s_end)) in sentence_spans.iter().enumerate() {
        let slice = &text[s_start..s_end];
        let mut sentence_unknowns = Vec::new();
        let mut sentence_unknown_seen = HashSet::new();

        let mut iter = slice.char_indices().peekable();
        while let Some((rel_start, ch)) = iter.next() {
            if !ch.is_ascii_alphabetic() {
                continue;
            }
            let mut rel_end = rel_start + ch.len_utf8();
            while let Some(&(next_idx, next_ch)) = iter.peek() {
                if next_ch.is_ascii_alphabetic()
                    || (next_ch == '\'' || next_ch == '-')
                        && slice[next_idx + next_ch.len_utf8()..]
                            .chars()
                            .next()
                            .is_some_and(|c| c.is_ascii_alphabetic())
                {
                    rel_end = next_idx + next_ch.len_utf8();
                    iter.next();
                } else {
                    break;
                }
            }

            let surface = &slice[rel_start..rel_end];
            let lower = surface.to_ascii_lowercase();
            let candidate_lemma = simple_lemma(&lower);

            let (status, resolved_lemma) = if known_lemmas.contains(&lower) {
                (TokenKnowledgeStatus::Known, lower)
            } else if known_lemmas.contains(&candidate_lemma) {
                (TokenKnowledgeStatus::Known, candidate_lemma)
            } else if learning_lemmas.contains(&lower) {
                (TokenKnowledgeStatus::Learning, lower)
            } else if learning_lemmas.contains(&candidate_lemma) {
                (TokenKnowledgeStatus::Learning, candidate_lemma)
            } else {
                (TokenKnowledgeStatus::Unknown, candidate_lemma)
            };

            total_words += 1;
            match status {
                TokenKnowledgeStatus::Known => known_words += 1,
                TokenKnowledgeStatus::Learning => learning_words += 1,
                TokenKnowledgeStatus::Unknown => {
                    unknown_words += 1;
                    if sentence_unknown_seen.insert(resolved_lemma.clone()) {
                        sentence_unknowns.push(resolved_lemma.clone());
                    }
                    if unique_unknown_set.insert(resolved_lemma.clone()) {
                        unique_unknown_lemmas.push(resolved_lemma.clone());
                    }
                }
            }

            tokens.push(AnalyzedToken {
                surface: surface.to_string(),
                lemma: resolved_lemma,
                status,
                start_byte: s_start + rel_start,
                end_byte: s_start + rel_end,
                sentence_index: s_idx,
            });
        }

        sentences.push(ExtractedSentence {
            index: s_idx,
            text_en: slice.to_string(),
            start_byte: s_start,
            end_byte: s_end,
            unknown_lemmas: sentence_unknowns,
        });
    }

    let known_ratio = if total_words == 0 {
        1.0
    } else {
        (known_words + learning_words) as f64 / total_words as f64
    };
    let comprehensibility_pct = known_ratio * 100.0;
    let band = classify_i_plus_one_band(known_ratio);

    // Peak score (1.0) at 0.94 known coverage, falling off smoothly away from 0.94.
    let i_plus_one_score = (1.0 - (known_ratio - 0.94).abs() * 3.0).clamp(0.0, 1.0);

    ReadingAnalysis {
        total_words,
        known_words,
        learning_words,
        unknown_words,
        unique_unknown_lemmas,
        known_ratio,
        comprehensibility_pct,
        i_plus_one_score,
        band,
        tokens,
        sentences,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn analyzes_i_plus_one_coverage_offsets_and_sentence_boundaries() {
        let text = "Every weekday, Lucas wakes up early. He drinks water and makes coffee!";
        let known: HashSet<String> = [
            "every", "lucas", "wake", "up", "early", "he", "drink", "water", "and", "make",
            "coffee",
        ]
        .into_iter()
        .map(String::from)
        .collect();
        let learning = HashSet::new();

        let analysis = analyze_reading_text(text, &known, &learning);
        assert_eq!(analysis.sentences.len(), 2);
        assert_eq!(analysis.total_words, 12);
        assert_eq!(analysis.unknown_words, 1);
        assert_eq!(analysis.unique_unknown_lemmas, vec!["weekday"]);
        assert_eq!(analysis.band, IPlusOneBand::IdealIPlusOne);

        // Verify byte offsets slice exact surfaces
        for tok in &analysis.tokens {
            assert_eq!(&text[tok.start_byte..tok.end_byte], tok.surface);
        }
        assert_eq!(analysis.sentences[0].unknown_lemmas, vec!["weekday"]);
        assert!(analysis.sentences[1].unknown_lemmas.is_empty());
    }
}
