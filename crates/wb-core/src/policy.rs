//! Fail-closed AI & MCP security policy, secret/token redaction,
//! `wb-visual` JSON block validator, and Socratic supervisor validator.

use regex::Regex;
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;
use thiserror::Error;

/// Capability class for MCP tools and assistant actions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CapabilityClass {
    Read,
    LocalWrite,
    LocalProposal,
}

/// Fail-closed authorization decision for a tool invocation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "decision", rename_all = "snake_case")]
pub enum PolicyDecision {
    Allow { capability: CapabilityClass },
    RequireApproval { reason: String },
    Deny { reason: String },
}

/// Looks up the capability class of a known MCP tool from `V2_CONTRACTS.md`.
/// Unknown tools return `None` (fail-closed).
pub fn tool_capability_class(tool_name: &str) -> Option<CapabilityClass> {
    match tool_name {
        "get_learner_snapshot"
        | "get_due_queue"
        | "get_weak_words"
        | "get_skill_graph"
        | "search_lexicon_fts"
        | "get_calibration_report"
        | "list_missions" => Some(CapabilityClass::Read),
        "build_custom_session" | "propose_sentence_variants" => Some(CapabilityClass::LocalProposal),
        "create_study_mission" | "import_reading_text" | "mine_sentence_card" => {
            Some(CapabilityClass::LocalWrite)
        }
        _ => None,
    }
}

/// Evaluates fail-closed MCP tool policy.
///
/// - Unknown tools are always `Deny`.
/// - `Read` and `LocalProposal` tools are `Allow`.
/// - `LocalWrite` tools from the assistant without `propose_only = true` require explicit user approval.
pub fn evaluate_tool_policy(
    tool_name: &str,
    propose_only: bool,
    assistant_origin: bool,
) -> PolicyDecision {
    let Some(class) = tool_capability_class(tool_name) else {
        return PolicyDecision::Deny {
            reason: format!("Unknown tool '{tool_name}' denied by fail-closed policy."),
        };
    };

    match class {
        CapabilityClass::Read => PolicyDecision::Allow {
            capability: CapabilityClass::Read,
        },
        CapabilityClass::LocalProposal => PolicyDecision::Allow {
            capability: CapabilityClass::LocalProposal,
        },
        CapabilityClass::LocalWrite => {
            if propose_only {
                PolicyDecision::Allow {
                    capability: CapabilityClass::LocalProposal,
                }
            } else if assistant_origin {
                PolicyDecision::RequireApproval {
                    reason: format!(
                        "Tool '{tool_name}' mutates local learner state and requires user approval."
                    ),
                }
            } else {
                PolicyDecision::Allow {
                    capability: CapabilityClass::LocalWrite,
                }
            }
        }
    }
}

/// Redacts common API keys, bearer tokens, and secret assignments from logs/messages.
pub fn redact_secrets(input: &str) -> String {
    static PATTERNS: OnceLock<Vec<Regex>> = OnceLock::new();
    let regexes = PATTERNS.get_or_init(|| {
        vec![
            Regex::new(r"(?i)\bBearer\s+[A-Za-z0-9._\-~+/]+=*").expect("valid bearer regex"),
            Regex::new(r"\bsk-[A-Za-z0-9_\-]{12,}\b").expect("valid sk regex"),
            Regex::new(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}\b").expect("valid gh regex"),
            Regex::new(r"\bAKIA[0-9A-Z]{16}\b").expect("valid aws regex"),
            Regex::new(r"(?i)\b(api[_-]?key|token|secret|password)\s*[:=]\s*([^\s,;]+)")
                .expect("valid kv regex"),
        ]
    });

    let mut out = input.to_string();
    for (idx, re) in regexes.iter().enumerate() {
        if idx == 4 {
            out = re.replace_all(&out, "$1=[REDACTED]").into_owned();
        } else {
            out = re.replace_all(&out, "[REDACTED]").into_owned();
        }
    }
    out
}

/// Errors returned by `wb-visual` JSON validation.
#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum VisualBlockError {
    #[error("invalid JSON: {0}")]
    InvalidJson(String),
    #[error("unsupported version {0} (expected 1)")]
    UnsupportedVersion(u32),
    #[error("validation failed: {0}")]
    InvalidSchema(String),
}

/// Tone enum for `metrics` and `bars` visual blocks.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VisualTone {
    Positive,
    Warning,
    Negative,
    Neutral,
}

/// Step status enum for `steps` visual blocks.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StepStatus {
    Done,
    Active,
    Pending,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MetricItem {
    pub label: String,
    pub value: String,
    #[serde(default)]
    pub delta: Option<String>,
    pub tone: VisualTone,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StepItem {
    pub step: u32,
    pub label: String,
    pub detail: String,
    pub status: StepStatus,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BarItem {
    pub label: String,
    pub value: f64,
    pub tone: VisualTone,
}

/// Discriminated union matching `V2_CONTRACTS.md` section 4 (`wb-visual`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum VisualBlock {
    Metrics {
        version: u32,
        title: String,
        #[serde(default)]
        subtitle: Option<String>,
        items: Vec<MetricItem>,
    },
    Steps {
        version: u32,
        title: String,
        #[serde(default)]
        subtitle: Option<String>,
        steps: Vec<StepItem>,
    },
    Comparison {
        version: u32,
        title: String,
        #[serde(default)]
        subtitle: Option<String>,
        columns: Vec<String>,
        rows: Vec<Vec<String>>,
    },
    Bars {
        version: u32,
        title: String,
        #[serde(default)]
        subtitle: Option<String>,
        #[serde(default)]
        unit: Option<String>,
        max: f64,
        bars: Vec<BarItem>,
    },
}

/// Parses and validates a single `wb-visual` JSON payload.
pub fn validate_visual_block_json(raw: &str) -> Result<VisualBlock, VisualBlockError> {
    let block: VisualBlock =
        serde_json::from_str(raw).map_err(|e| VisualBlockError::InvalidJson(e.to_string()))?;

    match &block {
        VisualBlock::Metrics {
            version,
            title,
            items,
            ..
        } => {
            if *version != 1 {
                return Err(VisualBlockError::UnsupportedVersion(*version));
            }
            if title.trim().is_empty() {
                return Err(VisualBlockError::InvalidSchema(
                    "metrics.title must be non-empty".to_string(),
                ));
            }
            if items.is_empty() {
                return Err(VisualBlockError::InvalidSchema(
                    "metrics.items must be non-empty".to_string(),
                ));
            }
        }
        VisualBlock::Steps {
            version,
            title,
            steps,
            ..
        } => {
            if *version != 1 {
                return Err(VisualBlockError::UnsupportedVersion(*version));
            }
            if title.trim().is_empty() {
                return Err(VisualBlockError::InvalidSchema(
                    "steps.title must be non-empty".to_string(),
                ));
            }
            if steps.is_empty() {
                return Err(VisualBlockError::InvalidSchema(
                    "steps.steps must be non-empty".to_string(),
                ));
            }
        }
        VisualBlock::Comparison {
            version,
            title,
            columns,
            rows,
            ..
        } => {
            if *version != 1 {
                return Err(VisualBlockError::UnsupportedVersion(*version));
            }
            if title.trim().is_empty() {
                return Err(VisualBlockError::InvalidSchema(
                    "comparison.title must be non-empty".to_string(),
                ));
            }
            if columns.is_empty() || rows.is_empty() {
                return Err(VisualBlockError::InvalidSchema(
                    "comparison.columns and rows must be non-empty".to_string(),
                ));
            }
            for (idx, row) in rows.iter().enumerate() {
                if row.len() != columns.len() {
                    return Err(VisualBlockError::InvalidSchema(format!(
                        "comparison row {idx} has {} cells, expected {}",
                        row.len(),
                        columns.len()
                    )));
                }
            }
        }
        VisualBlock::Bars {
            version,
            title,
            max,
            bars,
            ..
        } => {
            if *version != 1 {
                return Err(VisualBlockError::UnsupportedVersion(*version));
            }
            if title.trim().is_empty() {
                return Err(VisualBlockError::InvalidSchema(
                    "bars.title must be non-empty".to_string(),
                ));
            }
            if !max.is_finite() || *max <= 0.0 {
                return Err(VisualBlockError::InvalidSchema(
                    "bars.max must be > 0".to_string(),
                ));
            }
            if bars.is_empty() {
                return Err(VisualBlockError::InvalidSchema(
                    "bars.bars must be non-empty".to_string(),
                ));
            }
        }
    }

    Ok(block)
}

/// Interaction mode for the Socratic supervisor validator.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SocraticMode {
    GuidedPractice,
    Conversation,
    Explanation,
}

/// Result of validating an AI coach response against Socratic pedagogical rules.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SocraticValidationResult {
    pub valid: bool,
    pub violations: Vec<String>,
}

/// Validates an AI coach response:
/// - In `GuidedPractice` on try 1 (`attempt <= 1`): MUST withhold `expected_answer`.
/// - In `Conversation` mode: at most 1 question mark / trailing question per turn.
pub fn validate_socratic_response(
    response: &str,
    mode: SocraticMode,
    attempt: u32,
    expected_answer: Option<&str>,
) -> SocraticValidationResult {
    let mut violations = Vec::new();

    if mode == SocraticMode::GuidedPractice && attempt <= 1 {
        if let Some(expected) = expected_answer.map(str::trim).filter(|s| !s.is_empty()) {
            let escaped = regex::escape(&expected.to_ascii_lowercase());
            let pattern = format!(r"\b{escaped}\b");
            if let Ok(re) = Regex::new(&pattern) {
                if re.is_match(&response.to_ascii_lowercase()) {
                    violations.push(format!(
                        "Try 1 Socratic violation: response leaked expected answer '{expected}'."
                    ));
                }
            }
        }
    }

    if mode == SocraticMode::Conversation {
        let question_count = response.chars().filter(|&c| c == '?').count();
        if question_count > 1 {
            violations.push(format!(
                "Conversation Socratic violation: found {question_count} questions (max 1)."
            ));
        }
    }

    SocraticValidationResult {
        valid: violations.is_empty(),
        violations,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fail_closed_mcp_policy_enforces_capabilities() {
        assert_eq!(
            evaluate_tool_policy("get_due_queue", false, true),
            PolicyDecision::Allow {
                capability: CapabilityClass::Read
            }
        );
        assert_eq!(
            evaluate_tool_policy("build_custom_session", false, true),
            PolicyDecision::Allow {
                capability: CapabilityClass::LocalProposal
            }
        );
        assert!(matches!(
            evaluate_tool_policy("create_study_mission", false, true),
            PolicyDecision::RequireApproval { .. }
        ));
        assert_eq!(
            evaluate_tool_policy("create_study_mission", true, true),
            PolicyDecision::Allow {
                capability: CapabilityClass::LocalProposal
            }
        );
        assert!(matches!(
            evaluate_tool_policy("drop_database", false, false),
            PolicyDecision::Deny { .. }
        ));
    }

    #[test]
    fn secret_redaction_scrubs_keys_and_tokens() {
        let raw = "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abc.def key=sk-1234567890abcdef1234 api_key=mysecret123";
        let scrubbed = redact_secrets(raw);
        assert!(!scrubbed.contains("eyJhbGciOiJIUzI1NiJ9"));
        assert!(!scrubbed.contains("sk-1234567890abcdef1234"));
        assert!(!scrubbed.contains("mysecret123"));
        assert!(scrubbed.contains("[REDACTED]"));
    }

    #[test]
    fn visual_block_validator_accepts_valid_and_rejects_malformed() {
        let valid_metrics = r#"{
            "version": 1,
            "kind": "metrics",
            "title": "Weekly Retention",
            "items": [{ "label": "Observed", "value": "91%", "tone": "positive" }]
        }"#;
        assert!(validate_visual_block_json(valid_metrics).is_ok());

        let bad_comparison = r#"{
            "version": 1,
            "kind": "comparison",
            "title": "Borrow vs Lend",
            "columns": ["Word", "Direction"],
            "rows": [["borrow", "take", "extra-col"]]
        }"#;
        assert!(validate_visual_block_json(bad_comparison).is_err());

        let bad_version = r#"{
            "version": 2,
            "kind": "bars",
            "title": "Mastery",
            "max": 100,
            "bars": [{ "label": "Travel", "value": 42, "tone": "warning" }]
        }"#;
        assert!(matches!(
            validate_visual_block_json(bad_version),
            Err(VisualBlockError::UnsupportedVersion(2))
        ));
    }

    #[test]
    fn socratic_supervisor_catches_try1_leak_and_multiple_questions() {
        let leak = validate_socratic_response(
            "The word you need is schedule!",
            SocraticMode::GuidedPractice,
            1,
            Some("schedule"),
        );
        assert!(!leak.valid);

        let safe_hint = validate_socratic_response(
            "Pense na palavra em inglês para agenda ou cronograma. Começa com 's'.",
            SocraticMode::GuidedPractice,
            1,
            Some("schedule"),
        );
        assert!(safe_hint.valid);

        let too_many_q = validate_socratic_response(
            "Great point! What did you finish yesterday? And do you have any blockers?",
            SocraticMode::Conversation,
            2,
            None,
        );
        assert!(!too_many_q.valid);

        let one_q = validate_socratic_response(
            "Nice update! What is your main priority today?",
            SocraticMode::Conversation,
            2,
            None,
        );
        assert!(one_q.valid);
    }
}
