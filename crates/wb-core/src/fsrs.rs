//! Official FSRS-6 (21-parameter DSR) spaced-repetition scheduler.
//!
//! Numerically aligned with `fsrs==6.3.0` (`w[0..21]`, including forgetting-curve
//! decay `w[20]`, same-day short-term stability update, and state transitions).

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use std::fmt;
use std::str::FromStr;
use thiserror::Error;

/// Default FSRS-6 forgetting-curve decay parameter (`w[20]`).
pub const FSRS_DEFAULT_DECAY: f64 = 0.1542;

/// Official FSRS-6 default 21 parameters (`fsrs==6.3.0`).
pub const DEFAULT_PARAMETERS: [f64; 21] = [
    0.212,
    1.2931,
    2.3065,
    8.2956,
    6.4133,
    0.8334,
    3.0194,
    0.001,
    1.8722,
    0.1666,
    0.796,
    1.4835,
    0.0614,
    0.2629,
    1.6483,
    0.6014,
    1.8729,
    0.5425,
    0.0912,
    0.0658,
    FSRS_DEFAULT_DECAY,
];

/// Minimum allowed stability value.
pub const STABILITY_MIN: f64 = 0.001;

/// Maximum initial stability parameter bound.
pub const INITIAL_STABILITY_MAX: f64 = 100.0;

/// Minimum FSRS difficulty bound.
pub const MIN_DIFFICULTY: f64 = 1.0;

/// Maximum FSRS difficulty bound.
pub const MAX_DIFFICULTY: f64 = 10.0;

/// Lower bounds for each of the 21 FSRS-6 parameters.
pub const LOWER_BOUNDS_PARAMETERS: [f64; 21] = [
    STABILITY_MIN,
    STABILITY_MIN,
    STABILITY_MIN,
    STABILITY_MIN,
    1.0,
    0.001,
    0.001,
    0.001,
    0.0,
    0.0,
    0.001,
    0.001,
    0.001,
    0.001,
    0.0,
    0.0,
    1.0,
    0.0,
    0.0,
    0.0,
    0.1,
];

/// Upper bounds for each of the 21 FSRS-6 parameters.
pub const UPPER_BOUNDS_PARAMETERS: [f64; 21] = [
    INITIAL_STABILITY_MAX,
    INITIAL_STABILITY_MAX,
    INITIAL_STABILITY_MAX,
    INITIAL_STABILITY_MAX,
    10.0,
    4.0,
    4.0,
    0.75,
    4.5,
    0.8,
    3.5,
    5.0,
    0.25,
    0.9,
    4.0,
    1.0,
    6.0,
    2.0,
    2.0,
    0.8,
    0.8,
];

/// Errors produced when configuring or validating the FSRS-6 scheduler.
#[derive(Debug, Error, Clone, PartialEq)]
pub enum FsrsError {
    #[error("parameter w[{index}] = {value} is out of bounds [{min}, {max}]")]
    ParameterOutOfBounds {
        index: usize,
        value: f64,
        min: f64,
        max: f64,
    },
    #[error("desired_retention {0} must be in (0.0, 1.0)")]
    InvalidDesiredRetention(f64),
    #[error("maximum_interval {0} must be >= 1")]
    InvalidMaximumInterval(i64),
    #[error("invalid rating value: {0} (expected 1..=4)")]
    InvalidRating(u8),
    #[error("invalid card state: {0}")]
    InvalidCardState(String),
}

/// FSRS card lifecycle state (matches `fsrs_cards.state` contract).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CardState {
    New,
    Learning,
    Review,
    Relearning,
}

impl CardState {
    pub fn as_str(self) -> &'static str {
        match self {
            CardState::New => "new",
            CardState::Learning => "learning",
            CardState::Review => "review",
            CardState::Relearning => "relearning",
        }
    }
}

impl fmt::Display for CardState {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for CardState {
    type Err = FsrsError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s.trim().to_ascii_lowercase().as_str() {
            "new" => Ok(CardState::New),
            "learning" => Ok(CardState::Learning),
            "review" => Ok(CardState::Review),
            "relearning" => Ok(CardState::Relearning),
            other => Err(FsrsError::InvalidCardState(other.to_string())),
        }
    }
}

/// Review rating (`1`=Again, `2`=Hard, `3`=Good, `4`=Easy).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[repr(u8)]
pub enum Rating {
    Again = 1,
    Hard = 2,
    Good = 3,
    Easy = 4,
}

impl Rating {
    pub fn as_u8(self) -> u8 {
        self as u8
    }

    pub fn from_u8(value: u8) -> Result<Self, FsrsError> {
        match value {
            1 => Ok(Rating::Again),
            2 => Ok(Rating::Hard),
            3 => Ok(Rating::Good),
            4 => Ok(Rating::Easy),
            other => Err(FsrsError::InvalidRating(other)),
        }
    }

    pub fn as_f64(self) -> f64 {
        (self as u8) as f64
    }
}

/// Scheduler configuration for FSRS-6.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FsrsConfig {
    pub parameters: [f64; 21],
    pub desired_retention: f64,
    /// Learning steps in seconds (default: `[60, 600]` = 1m, 10m).
    pub learning_steps_secs: Vec<i64>,
    /// Relearning steps in seconds (default: `[600]` = 10m).
    pub relearning_steps_secs: Vec<i64>,
    /// Maximum scheduled interval in days (default: `36500`).
    pub maximum_interval: i64,
}

impl Default for FsrsConfig {
    fn default() -> Self {
        Self {
            parameters: DEFAULT_PARAMETERS,
            desired_retention: 0.90,
            learning_steps_secs: vec![60, 600],
            relearning_steps_secs: vec![600],
            maximum_interval: 36_500,
        }
    }
}

/// Pure domain state for an FSRS-6 card.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FsrsCardState {
    pub state: CardState,
    pub stability: f64,
    pub difficulty: f64,
    pub elapsed_days: f64,
    pub scheduled_days: f64,
    pub reps: u32,
    pub lapses: u32,
    /// Current learning/relearning step index (`None` in `Review`).
    pub step: Option<usize>,
    pub last_review_at: Option<DateTime<Utc>>,
    pub due_at: DateTime<Utc>,
}

impl FsrsCardState {
    /// Creates a brand-new card due at `now`.
    pub fn new_card(now: DateTime<Utc>) -> Self {
        Self {
            state: CardState::New,
            stability: 0.0,
            difficulty: 5.0,
            elapsed_days: 0.0,
            scheduled_days: 0.0,
            reps: 0,
            lapses: 0,
            step: Some(0),
            last_review_at: None,
            due_at: now,
        }
    }
}

/// Next-interval preview for each of the 4 ratings (in days).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct IntervalPreviews {
    pub again_days: f64,
    pub hard_days: f64,
    pub good_days: f64,
    pub easy_days: f64,
}

/// Result of applying a single review to an FSRS-6 card.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ReviewOutcome {
    pub card: FsrsCardState,
    pub rating: Rating,
    pub stability_before: f64,
    pub stability_after: f64,
    pub difficulty_before: f64,
    pub difficulty_after: f64,
    pub retrievability_before: f64,
    pub scheduled_days: f64,
    pub reviewed_at: DateTime<Utc>,
}

/// Deterministic FSRS-6 scheduler.
#[derive(Debug, Clone, PartialEq)]
pub struct FsrsScheduler {
    config: FsrsConfig,
    decay: f64,
    factor: f64,
}

impl Default for FsrsScheduler {
    fn default() -> Self {
        Self::new(FsrsConfig::default()).expect("default FSRS-6 config is valid")
    }
}

impl FsrsScheduler {
    /// Validates parameters and constructs a new FSRS-6 scheduler.
    pub fn new(config: FsrsConfig) -> Result<Self, FsrsError> {
        for i in 0..21 {
            let v = config.parameters[i];
            let min = LOWER_BOUNDS_PARAMETERS[i];
            let max = UPPER_BOUNDS_PARAMETERS[i];
            if !v.is_finite() || v < min || v > max {
                return Err(FsrsError::ParameterOutOfBounds {
                    index: i,
                    value: v,
                    min,
                    max,
                });
            }
        }
        if !config.desired_retention.is_finite()
            || config.desired_retention <= 0.0
            || config.desired_retention >= 1.0
        {
            return Err(FsrsError::InvalidDesiredRetention(config.desired_retention));
        }
        if config.maximum_interval < 1 {
            return Err(FsrsError::InvalidMaximumInterval(config.maximum_interval));
        }

        let decay = -config.parameters[20];
        let factor = 0.9_f64.powf(1.0 / decay) - 1.0;

        Ok(Self {
            config,
            decay,
            factor,
        })
    }

    pub fn config(&self) -> &FsrsConfig {
        &self.config
    }

    /// Computes FSRS-6 retrievability `R(t, S) = (1 + factor * t / S)^(-w[20])`.
    pub fn retrievability(&self, stability: f64, elapsed_days: f64) -> f64 {
        if stability <= 0.0 || !stability.is_finite() {
            return 0.0;
        }
        let elapsed = elapsed_days.max(0.0);
        (1.0 + self.factor * elapsed / stability).powf(self.decay)
    }

    /// Computes a card's retrievability at `now`, matching `fsrs==6.3.0` day granularity.
    pub fn card_retrievability(&self, card: &FsrsCardState, now: DateTime<Utc>) -> f64 {
        let Some(last_review) = card.last_review_at else {
            return 0.0;
        };
        if card.state == CardState::New || card.stability <= 0.0 {
            return 0.0;
        }
        let elapsed_days = (now - last_review).num_days().max(0) as f64;
        self.retrievability(card.stability, elapsed_days)
    }

    /// Applies one review to `card` at timestamp `now` and returns the updated state + log metrics.
    pub fn review(
        &self,
        card: &FsrsCardState,
        rating: Rating,
        now: DateTime<Utc>,
    ) -> ReviewOutcome {
        let stability_before = card.stability;
        let difficulty_before = card.difficulty;
        let retrievability_before = self.card_retrievability(card, now);

        let mut next = card.clone();
        let days_since_last_review = next.last_review_at.map(|last| (now - last).num_days());
        let elapsed_days = days_since_last_review.map(|d| d.max(0) as f64).unwrap_or(0.0);

        let next_interval_secs: i64 = match next.state {
            CardState::New | CardState::Learning => {
                let is_uninitialized = next.state == CardState::New
                    || next.last_review_at.is_none()
                    || next.stability <= 0.0;

                if is_uninitialized {
                    next.stability = self.initial_stability(rating);
                    next.difficulty = self.initial_difficulty(rating, true);
                } else if days_since_last_review.is_some_and(|d| d < 1) {
                    next.stability = self.short_term_stability(next.stability, rating);
                    next.difficulty = self.next_difficulty(next.difficulty, rating);
                } else {
                    let r = self.card_retrievability(card, now);
                    next.stability = self.next_stability(next.difficulty, next.stability, r, rating);
                    next.difficulty = self.next_difficulty(next.difficulty, rating);
                }

                let current_step = next.step.unwrap_or(0);
                let steps = &self.config.learning_steps_secs;

                if steps.is_empty()
                    || (current_step >= steps.len()
                        && matches!(rating, Rating::Hard | Rating::Good | Rating::Easy))
                {
                    next.state = CardState::Review;
                    next.step = None;
                    self.next_interval_days(next.stability) * 86_400
                } else {
                    next.state = CardState::Learning;
                    match rating {
                        Rating::Again => {
                            next.step = Some(0);
                            steps[0]
                        }
                        Rating::Hard => {
                            next.step = Some(current_step);
                            if current_step == 0 && steps.len() == 1 {
                                ((steps[0] as f64) * 1.5).round() as i64
                            } else if current_step == 0 && steps.len() >= 2 {
                                ((steps[0] + steps[1]) as f64 / 2.0).round() as i64
                            } else {
                                steps[current_step]
                            }
                        }
                        Rating::Good => {
                            if current_step + 1 == steps.len() {
                                next.state = CardState::Review;
                                next.step = None;
                                self.next_interval_days(next.stability) * 86_400
                            } else {
                                let ns = current_step + 1;
                                next.step = Some(ns);
                                steps[ns]
                            }
                        }
                        Rating::Easy => {
                            next.state = CardState::Review;
                            next.step = None;
                            self.next_interval_days(next.stability) * 86_400
                        }
                    }
                }
            }
            CardState::Review => {
                if days_since_last_review.is_some_and(|d| d < 1) {
                    next.stability = self.short_term_stability(next.stability, rating);
                } else {
                    let r = self.card_retrievability(card, now);
                    next.stability = self.next_stability(next.difficulty, next.stability, r, rating);
                }
                next.difficulty = self.next_difficulty(next.difficulty, rating);

                match rating {
                    Rating::Again => {
                        next.lapses = next.lapses.saturating_add(1);
                        let steps = &self.config.relearning_steps_secs;
                        if steps.is_empty() {
                            next.step = None;
                            self.next_interval_days(next.stability) * 86_400
                        } else {
                            next.state = CardState::Relearning;
                            next.step = Some(0);
                            steps[0]
                        }
                    }
                    Rating::Hard | Rating::Good | Rating::Easy => {
                        next.step = None;
                        self.next_interval_days(next.stability) * 86_400
                    }
                }
            }
            CardState::Relearning => {
                if days_since_last_review.is_some_and(|d| d < 1) {
                    next.stability = self.short_term_stability(next.stability, rating);
                } else {
                    let r = self.card_retrievability(card, now);
                    next.stability = self.next_stability(next.difficulty, next.stability, r, rating);
                }
                next.difficulty = self.next_difficulty(next.difficulty, rating);

                let current_step = next.step.unwrap_or(0);
                let steps = &self.config.relearning_steps_secs;

                if steps.is_empty()
                    || (current_step >= steps.len()
                        && matches!(rating, Rating::Hard | Rating::Good | Rating::Easy))
                {
                    next.state = CardState::Review;
                    next.step = None;
                    self.next_interval_days(next.stability) * 86_400
                } else {
                    match rating {
                        Rating::Again => {
                            next.step = Some(0);
                            steps[0]
                        }
                        Rating::Hard => {
                            next.step = Some(current_step);
                            if current_step == 0 && steps.len() == 1 {
                                ((steps[0] as f64) * 1.5).round() as i64
                            } else if current_step == 0 && steps.len() >= 2 {
                                ((steps[0] + steps[1]) as f64 / 2.0).round() as i64
                            } else {
                                steps[current_step]
                            }
                        }
                        Rating::Good => {
                            if current_step + 1 == steps.len() {
                                next.state = CardState::Review;
                                next.step = None;
                                self.next_interval_days(next.stability) * 86_400
                            } else {
                                let ns = current_step + 1;
                                next.step = Some(ns);
                                steps[ns]
                            }
                        }
                        Rating::Easy => {
                            next.state = CardState::Review;
                            next.step = None;
                            self.next_interval_days(next.stability) * 86_400
                        }
                    }
                }
            }
        };

        let scheduled_days = next_interval_secs as f64 / 86_400.0;
        next.elapsed_days = elapsed_days;
        next.scheduled_days = scheduled_days;
        next.reps = next.reps.saturating_add(1);
        next.last_review_at = Some(now);
        next.due_at = now + Duration::seconds(next_interval_secs);

        let stability_after = next.stability;
        let difficulty_after = next.difficulty;

        ReviewOutcome {
            card: next,
            rating,
            stability_before,
            stability_after,
            difficulty_before,
            difficulty_after,
            retrievability_before,
            scheduled_days,
            reviewed_at: now,
        }
    }

    /// Previews next intervals (in days) for all four ratings without mutating `card`.
    pub fn preview_intervals(&self, card: &FsrsCardState, now: DateTime<Utc>) -> IntervalPreviews {
        IntervalPreviews {
            again_days: self.review(card, Rating::Again, now).scheduled_days,
            hard_days: self.review(card, Rating::Hard, now).scheduled_days,
            good_days: self.review(card, Rating::Good, now).scheduled_days,
            easy_days: self.review(card, Rating::Easy, now).scheduled_days,
        }
    }

    fn clamp_difficulty(d: f64) -> f64 {
        d.clamp(MIN_DIFFICULTY, MAX_DIFFICULTY)
    }

    fn clamp_stability(s: f64) -> f64 {
        s.max(STABILITY_MIN)
    }

    fn initial_stability(&self, rating: Rating) -> f64 {
        let idx = (rating.as_u8() - 1) as usize;
        Self::clamp_stability(self.config.parameters[idx])
    }

    fn initial_difficulty(&self, rating: Rating, clamp: bool) -> f64 {
        let w = &self.config.parameters;
        let d = w[4] - (w[5] * (rating.as_f64() - 1.0)).exp() + 1.0;
        if clamp {
            Self::clamp_difficulty(d)
        } else {
            d
        }
    }

    fn next_interval_days(&self, stability: f64) -> i64 {
        let raw = (stability / self.factor)
            * (self.config.desired_retention.powf(1.0 / self.decay) - 1.0);
        // Python `round()` uses round-half-to-even; Rust `round_ties_even()` matches it exactly.
        let rounded = raw.round_ties_even() as i64;
        rounded.clamp(1, self.config.maximum_interval)
    }

    fn short_term_stability(&self, stability: f64, rating: Rating) -> f64 {
        let w = &self.config.parameters;
        let mut inc = (w[17] * (rating.as_f64() - 3.0 + w[18])).exp() * stability.powf(-w[19]);
        if matches!(rating, Rating::Good | Rating::Easy) {
            inc = inc.max(1.0);
        }
        Self::clamp_stability(stability * inc)
    }

    fn next_difficulty(&self, difficulty: f64, rating: Rating) -> f64 {
        let w = &self.config.parameters;
        let arg1 = self.initial_difficulty(Rating::Easy, false);
        let delta_d = -(w[6] * (rating.as_f64() - 3.0));
        let linear_damping = (10.0 - difficulty) * delta_d / 9.0;
        let arg2 = difficulty + linear_damping;
        let next_d = w[7] * arg1 + (1.0 - w[7]) * arg2;
        Self::clamp_difficulty(next_d)
    }

    fn next_stability(
        &self,
        difficulty: f64,
        stability: f64,
        retrievability: f64,
        rating: Rating,
    ) -> f64 {
        let next = match rating {
            Rating::Again => self.next_forget_stability(difficulty, stability, retrievability),
            Rating::Hard | Rating::Good | Rating::Easy => {
                self.next_recall_stability(difficulty, stability, retrievability, rating)
            }
        };
        Self::clamp_stability(next)
    }

    fn next_forget_stability(&self, difficulty: f64, stability: f64, retrievability: f64) -> f64 {
        let w = &self.config.parameters;
        let long_term = w[11]
            * difficulty.powf(-w[12])
            * ((stability + 1.0).powf(w[13]) - 1.0)
            * ((1.0 - retrievability) * w[14]).exp();
        let short_term = stability / (w[17] * w[18]).exp();
        long_term.min(short_term)
    }

    fn next_recall_stability(
        &self,
        difficulty: f64,
        stability: f64,
        retrievability: f64,
        rating: Rating,
    ) -> f64 {
        let w = &self.config.parameters;
        let hard_penalty = if rating == Rating::Hard { w[15] } else { 1.0 };
        let easy_bonus = if rating == Rating::Easy { w[16] } else { 1.0 };
        stability
            * (1.0
                + w[8].exp()
                    * (11.0 - difficulty)
                    * stability.powf(-w[9])
                    * (((1.0 - retrievability) * w[10]).exp() - 1.0)
                    * hard_penalty
                    * easy_bonus)
    }
}

/// Derives an FSRS-6 rating from learner interaction signals.
///
/// Pedagogical invariant: supported answers (hints, translation reveal, audio replay)
/// NEVER rate `Good` or `Easy` and therefore NEVER promote independent mastery.
pub fn derive_rating(
    first_try_correct: bool,
    support_used: bool,
    attempts: u32,
    latency_ms: u64,
) -> Rating {
    if support_used {
        return if first_try_correct && attempts <= 1 {
            Rating::Hard
        } else {
            Rating::Again
        };
    }

    if !first_try_correct {
        return if attempts <= 2 {
            Rating::Hard
        } else {
            Rating::Again
        };
    }

    if latency_ms > 0 && latency_ms <= 2_500 && attempts <= 1 {
        Rating::Easy
    } else if latency_ms >= 12_000 {
        Rating::Hard
    } else {
        Rating::Good
    }
}

/// Returns true only when a review qualifies as independent mastery promotion.
pub fn promotes_independent_mastery(rating: Rating, support_used: bool) -> bool {
    !support_used && matches!(rating, Rating::Good | Rating::Easy)
}

/// Applies deterministic hash-based interval fuzzing (`±5%`) for intervals `>= 7.0` days
/// to prevent review bunching while keeping short intervals and golden tests deterministic.
pub fn apply_interval_fuzz(days: f64, seed: u64) -> f64 {
    if !days.is_finite() || days < 7.0 {
        return days;
    }
    // SplitMix64 mixing on seed + days bit pattern
    let mut z = seed
        .wrapping_add(0x9E37_79B9_7F4A_7C15)
        .wrapping_add(days.to_bits());
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^= z >> 31;

    // Map to [-0.05, +0.05]
    let unit = (z as f64) / (u64::MAX as f64); // [0.0, 1.0]
    let delta = (unit * 2.0 - 1.0) * 0.05;
    (days * (1.0 + delta)).max(1.0)
}

/// Single point on the FSRS retention-vs-workload tradeoff curve.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct WorkloadPoint {
    pub desired_retention: f64,
    pub estimated_daily_reviews: f64,
    pub avg_interval_days: f64,
}

/// Simulates steady-state daily review workload and average interval across candidate
/// `desired_retention` targets for a deck's current card `stabilities`.
pub fn simulate_workload_curve(stabilities: &[f64], retentions: &[f64]) -> Vec<WorkloadPoint> {
    let decay = -FSRS_DEFAULT_DECAY;
    let factor = 0.9_f64.powf(1.0 / decay) - 1.0;

    let valid_stabilities: Vec<f64> = stabilities
        .iter()
        .copied()
        .filter(|s| s.is_finite() && *s > 0.0)
        .collect();

    retentions
        .iter()
        .copied()
        .map(|raw_r| {
            let r = raw_r.clamp(0.50, 0.99);
            if valid_stabilities.is_empty() {
                return WorkloadPoint {
                    desired_retention: r,
                    estimated_daily_reviews: 0.0,
                    avg_interval_days: 0.0,
                };
            }
            let multiplier = (r.powf(1.0 / decay) - 1.0) / factor;
            let mut total_daily_reviews = 0.0;
            let mut total_interval = 0.0;
            for &s in &valid_stabilities {
                let interval = (s * multiplier).clamp(1.0, 36_500.0);
                total_daily_reviews += 1.0 / interval;
                total_interval += interval;
            }
            WorkloadPoint {
                desired_retention: r,
                estimated_daily_reviews: total_daily_reviews,
                avg_interval_days: total_interval / valid_stabilities.len() as f64,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn default_scheduler_validates_and_initializes() {
        let scheduler = FsrsScheduler::default();
        let now = Utc.with_ymd_and_hms(2026, 12, 22, 12, 0, 0).unwrap();
        let card = FsrsCardState::new_card(now);
        assert_eq!(scheduler.card_retrievability(&card, now), 0.0);

        let out = scheduler.review(&card, Rating::Good, now);
        assert_eq!(out.card.state, CardState::Learning);
        assert_eq!(out.card.step, Some(1));
        assert!((out.stability_after - DEFAULT_PARAMETERS[2]).abs() < 1e-6);
        assert_eq!(out.card.reps, 1);
        assert_eq!(out.card.lapses, 0);
    }

    #[test]
    fn support_used_never_rates_good_or_easy() {
        for first_try in [false, true] {
            for attempts in 0..=4 {
                for latency in [500, 2000, 5000, 15000] {
                    let r = derive_rating(first_try, true, attempts, latency);
                    assert!(
                        matches!(r, Rating::Again | Rating::Hard),
                        "supported answer must never rate Good/Easy, got {r:?}"
                    );
                    assert!(!promotes_independent_mastery(r, true));
                }
            }
        }
    }

    #[test]
    fn unsupported_fast_first_try_rates_easy_and_normal_rates_good() {
        assert_eq!(derive_rating(true, false, 1, 1800), Rating::Easy);
        assert_eq!(derive_rating(true, false, 1, 4500), Rating::Good);
        assert_eq!(derive_rating(true, false, 1, 14000), Rating::Hard);
        assert_eq!(derive_rating(false, false, 2, 3000), Rating::Hard);
        assert_eq!(derive_rating(false, false, 3, 3000), Rating::Again);
        assert!(promotes_independent_mastery(Rating::Good, false));
        assert!(promotes_independent_mastery(Rating::Easy, false));
        assert!(!promotes_independent_mastery(Rating::Hard, false));
    }

    #[test]
    fn parameter_bounds_are_enforced() {
        let mut cfg = FsrsConfig::default();
        cfg.parameters[20] = 0.05; // below 0.1 bound
        assert!(matches!(
            FsrsScheduler::new(cfg),
            Err(FsrsError::ParameterOutOfBounds { index: 20, .. })
        ));
    }

    #[test]
    fn review_sequence_transitions_and_lapses() {
        let scheduler = FsrsScheduler::default();
        let t0 = Utc.with_ymd_and_hms(2026, 1, 1, 10, 0, 0).unwrap();
        let c0 = FsrsCardState::new_card(t0);

        // Step 0 -> Learning step 1 (10m)
        let o1 = scheduler.review(&c0, Rating::Good, t0);
        assert_eq!(o1.card.state, CardState::Learning);
        assert_eq!(o1.card.due_at, t0 + Duration::minutes(10));

        // Same-day review at +10m -> graduates to Review
        let t1 = t0 + Duration::minutes(10);
        let o2 = scheduler.review(&o1.card, Rating::Good, t1);
        assert_eq!(o2.card.state, CardState::Review);
        assert!(o2.scheduled_days >= 1.0);

        // Multi-day review on due date -> Good grows stability
        let t2 = o2.card.due_at;
        let o3 = scheduler.review(&o2.card, Rating::Good, t2);
        assert_eq!(o3.card.state, CardState::Review);
        assert!(o3.stability_after > o2.stability_after);

        // Lapse on next due date -> Relearning, lapses == 1
        let t3 = o3.card.due_at;
        let o4 = scheduler.review(&o3.card, Rating::Again, t3);
        assert_eq!(o4.card.state, CardState::Relearning);
        assert_eq!(o4.card.lapses, 1);
        assert!(o4.stability_after < o3.stability_after);
    }

    #[test]
    fn interval_fuzz_is_deterministic_bounded_and_skips_short_intervals() {
        assert_eq!(apply_interval_fuzz(3.0, 42), 3.0);
        assert_eq!(apply_interval_fuzz(6.99, 42), 6.99);

        let f1 = apply_interval_fuzz(30.0, 12345);
        let f2 = apply_interval_fuzz(30.0, 12345);
        assert_eq!(f1, f2);
        assert!((28.5..=31.5).contains(&f1));

        let f3 = apply_interval_fuzz(30.0, 99999);
        assert!((28.5..=31.5).contains(&f3));
        assert_ne!(f1, f3);
    }

    #[test]
    fn workload_curve_increases_reviews_with_higher_retention() {
        let stabilities = vec![5.0, 12.0, 30.0, 60.0, 90.0];
        let curve = simulate_workload_curve(&stabilities, &[0.80, 0.90, 0.95]);
        assert_eq!(curve.len(), 3);
        assert!(curve[0].avg_interval_days > curve[1].avg_interval_days);
        assert!(curve[1].avg_interval_days > curve[2].avg_interval_days);
        assert!(curve[0].estimated_daily_reviews < curve[1].estimated_daily_reviews);
        assert!(curve[1].estimated_daily_reviews < curve[2].estimated_daily_reviews);
    }
}
