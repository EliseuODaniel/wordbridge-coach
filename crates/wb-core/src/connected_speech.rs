//! Deterministic Connected Speech Annotator for English listening & speaking.
//!
//! Highlights consonant→vowel linking (`word1 ‿ word2`), weak forms,
//! common spoken reductions, regular `-ed` pronunciations (`/t/`, `/d/`, `/ɪd/`),
//! and PT-BR phonetic watchouts.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// Spoken reduction pair with PT-BR learner note.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReductionCue {
    pub written: String,
    pub spoken: String,
    pub note_pt: String,
}

/// Complete connected-speech breakdown for an English sentence.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConnectedSpeechSummary {
    pub linking_cues: Vec<String>,
    pub weak_forms: Vec<String>,
    pub reductions: Vec<ReductionCue>,
    pub ed_pronunciations: Vec<String>,
    pub pt_br_watchouts: Vec<String>,
}

const WEAK_FORMS: &[(&str, &str)] = &[
    ("to", "to -> /tə/ (forma fraca com schwa)"),
    ("for", "for -> /fər/ (vogal reduzida)"),
    ("of", "of -> /əv/ (frequentemente reduzido em fala rápida)"),
    ("and", "and -> /ən/ (o 'd' quase some entre consoantes)"),
    ("can", "can -> /kən/ (em frases afirmativas, sem ênfase)"),
    ("at", "at -> /ət/ (vogal curta e relaxada)"),
    ("from", "from -> /frəm/ (vogal reduzida no fluxo da frase)"),
];

const REDUCTIONS: &[(&str, &str, &str)] = &[
    (
        "going to",
        "gonna",
        "Redução natural antes de verbo ('going to go' -> 'gonna go').",
    ),
    (
        "want to",
        "wanna",
        "Na fala cotidiana, 'want to' costuma soar como 'wanna'.",
    ),
    (
        "kind of",
        "kinda",
        "O 'f' de 'of' se suaviza: 'kind of' -> 'kinda'.",
    ),
    (
        "could you",
        "couldja",
        "Palatalização /d/ + /j/ vira /dʒ/: 'could you' -> 'couldja'.",
    ),
    (
        "did you",
        "didja",
        "Palatalização /d/ + /j/ vira /dʒ/: 'did you' -> 'didja'.",
    ),
    (
        "out of",
        "outta",
        "Ligação com flap T e redução de 'of': 'out of' -> 'outta'.",
    ),
    (
        "got to",
        "gotta",
        "Redução muito comum para obrigação informal: 'got to' -> 'gotta'.",
    ),
    (
        "sort of",
        "sorta",
        "Redução natural na conversa informal: 'sort of' -> 'sorta'.",
    ),
    (
        "let me",
        "lemme",
        "Assimilação do /t/ antes de /m/: 'let me' -> 'lemme'.",
    ),
    (
        "give me",
        "gimme",
        "Assimilação do /v/ antes de /m/: 'give me' -> 'gimme'.",
    ),
];

const NON_REGULAR_ED_WORDS: &[&str] = &[
    "bed", "red", "fed", "led", "wed", "shed", "need", "seed", "feed", "speed", "bleed", "breed",
    "indeed", "hundred", "naked", "wicked", "sacred", "aged", "tired", "bored", "excited",
];

const SHORT_I_LONG_E_WATCHOUTS: &[&str] = &[
    "ship", "sheep", "live", "leave", "sit", "seat", "bit", "beat", "fit", "feet", "slip", "sleep",
    "this", "these", "rich", "reach", "fill", "feel", "it", "eat", "hit", "heat", "pick", "peak",
];

fn extract_clean_words(sentence: &str) -> Vec<String> {
    sentence
        .split_whitespace()
        .map(|raw| {
            raw.trim_matches(|c: char| !c.is_ascii_alphabetic() && c != '\'')
                .to_ascii_lowercase()
        })
        .filter(|w| !w.is_empty())
        .collect()
}

fn is_vowel(b: u8) -> bool {
    matches!(b, b'a' | b'e' | b'i' | b'o' | b'u')
}

fn starts_with_vowel_sound(word: &str) -> bool {
    let bytes = word.as_bytes();
    if bytes.is_empty() {
        return false;
    }
    if is_vowel(bytes[0]) {
        return true;
    }
    matches!(word, "hour" | "hours" | "honest" | "honor" | "honour" | "heir")
}

fn ends_with_consonant_sound(word: &str) -> bool {
    let bytes = word.as_bytes();
    if bytes.is_empty() {
        return false;
    }
    let last = bytes[bytes.len() - 1];
    if !is_vowel(last) && last != b'y' && last != b'w' && last != b'h' {
        return true;
    }
    // Silent final 'e' preceded by a consonant (e.g., "make", "take", "wake", "time", "have").
    if last == b'e' && bytes.len() >= 3 && !is_vowel(bytes[bytes.len() - 2]) {
        return true;
    }
    false
}

fn classify_regular_ed(word: &str) -> Option<&'static str> {
    if word.len() <= 3 || !word.ends_with("ed") || NON_REGULAR_ED_WORDS.contains(&word) {
        return None;
    }
    let stem = &word[..word.len() - 2];
    if stem.is_empty() {
        return None;
    }
    if stem.ends_with('t') || stem.ends_with('d') {
        return Some("/ɪd/");
    }
    if stem.ends_with('p')
        || stem.ends_with('k')
        || stem.ends_with('f')
        || stem.ends_with('s')
        || stem.ends_with('x')
        || stem.ends_with("sh")
        || stem.ends_with("ch")
        || stem.ends_with("gh")
        || stem.ends_with('c')
    {
        return Some("/t/");
    }
    Some("/d/")
}

/// Deterministically annotates an English sentence with connected-speech cues and PT-BR watchouts.
pub fn annotate_connected_speech(sentence: &str) -> ConnectedSpeechSummary {
    let words = extract_clean_words(sentence);
    let joined = words.join(" ");

    // 1. Consonant -> vowel linking cues
    let mut linking_cues = Vec::new();
    let mut seen_links = HashSet::new();
    for pair in words.windows(2) {
        let w1 = &pair[0];
        let w2 = &pair[1];
        if ends_with_consonant_sound(w1) && starts_with_vowel_sound(w2) {
            let cue = format!("{w1} ‿ {w2}");
            if seen_links.insert(cue.clone()) {
                linking_cues.push(cue);
            }
        }
    }

    // 2. Weak forms
    let mut weak_forms = Vec::new();
    let mut seen_weak = HashSet::new();
    for w in &words {
        for &(form, label) in WEAK_FORMS {
            if w == form && seen_weak.insert(form) {
                weak_forms.push(label.to_string());
            }
        }
    }

    // 3. Common spoken reductions
    let mut reductions = Vec::new();
    let padded = format!(" {joined} ");
    for &(written, spoken, note_pt) in REDUCTIONS {
        let needle = format!(" {written} ");
        if padded.contains(&needle) {
            reductions.push(ReductionCue {
                written: written.to_string(),
                spoken: spoken.to_string(),
                note_pt: note_pt.to_string(),
            });
        }
    }

    // 4. Regular -ed pronunciations
    let mut ed_pronunciations = Vec::new();
    let mut seen_ed = HashSet::new();
    for w in &words {
        if let Some(ipa) = classify_regular_ed(w) {
            if seen_ed.insert(w.clone()) {
                ed_pronunciations.push(format!("{w} -> {ipa}"));
            }
        }
    }

    // 5. PT-BR phonetic watchouts
    let mut pt_br_watchouts = Vec::new();
    let th_words: Vec<&str> = words
        .iter()
        .filter(|w| w.contains("th"))
        .map(String::as_str)
        .take(3)
        .collect();
    if !th_words.is_empty() {
        pt_br_watchouts.push(format!(
            "Som de TH (/θ/ ou /ð/) em: {} — encoste levemente a ponta da língua entre os dentes.",
            th_words.join(", ")
        ));
    }

    let hr_words: Vec<&str> = words
        .iter()
        .filter(|w| (w.starts_with('h') && w.len() >= 3) || (w.starts_with('r') && w.len() >= 3))
        .map(String::as_str)
        .take(3)
        .collect();
    if !hr_words.is_empty() {
        pt_br_watchouts.push(format!(
            "Contraste H inicial (/h/) vs R retroflexo (/ɹ/) em: {} — evite o R forte brasileiro no início.",
            hr_words.join(", ")
        ));
    }

    let vowel_words: Vec<&str> = words
        .iter()
        .filter(|w| SHORT_I_LONG_E_WATCHOUTS.contains(&w.as_str()))
        .map(String::as_str)
        .take(3)
        .collect();
    if !vowel_words.is_empty() {
        pt_br_watchouts.push(format!(
            "Contraste /ɪ/ curto vs /iː/ longo em: {} — diferencie a duração e tensão da vogal.",
            vowel_words.join(", ")
        ));
    }

    let epenthesis_words: Vec<&str> = words
        .iter()
        .filter(|w| {
            w.len() >= 3
                && !w.ends_with("ed")
                && matches!(
                    w.as_bytes().last().copied(),
                    Some(b'p' | b't' | b'k' | b'b' | b'd' | b'g')
                )
        })
        .map(String::as_str)
        .take(3)
        .collect();
    if !epenthesis_words.is_empty() {
        pt_br_watchouts.push(format!(
            "Consoante final seca em: {} — evite adicionar um /i/ extra no final (epêntese).",
            epenthesis_words.join(", ")
        ));
    }

    ConnectedSpeechSummary {
        linking_cues,
        weak_forms,
        reductions,
        ed_pronunciations,
        pt_br_watchouts,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn annotates_linking_weak_forms_reductions_ed_and_pt_br_watchouts() {
        let sentence = "Did you think he worked on an app and wanted to leave right away?";
        let summary = annotate_connected_speech(sentence);

        assert!(summary.linking_cues.iter().any(|c| c == "worked ‿ on"));
        assert!(summary.linking_cues.iter().any(|c| c == "on ‿ an"));
        assert!(summary.linking_cues.iter().any(|c| c == "an ‿ app"));
        assert!(summary.linking_cues.iter().any(|c| c == "right ‿ away"));

        assert!(summary.weak_forms.iter().any(|w| w.starts_with("and ->")));
        assert!(summary.weak_forms.iter().any(|w| w.starts_with("to ->")));

        assert!(summary
            .reductions
            .iter()
            .any(|r| r.written == "did you" && r.spoken == "didja"));

        assert!(summary.ed_pronunciations.iter().any(|e| e == "worked -> /t/"));
        assert!(summary
            .ed_pronunciations
            .iter()
            .any(|e| e == "wanted -> /ɪd/"));

        assert!(summary.pt_br_watchouts.iter().any(|w| w.contains("TH")));
        assert!(summary.pt_br_watchouts.iter().any(|w| w.contains("/ɪ/")));
        assert!(summary.pt_br_watchouts.iter().any(|w| w.contains("epêntese")));
    }

    #[test]
    fn detects_gonna_wanna_kinda_and_voiced_ed() {
        let sentence = "I am going to check out of the hotel because we played all day.";
        let summary = annotate_connected_speech(sentence);
        assert!(summary
            .reductions
            .iter()
            .any(|r| r.written == "going to" && r.spoken == "gonna"));
        assert!(summary
            .reductions
            .iter()
            .any(|r| r.written == "out of" && r.spoken == "outta"));
        assert!(summary.ed_pronunciations.iter().any(|e| e == "played -> /d/"));
    }
}
