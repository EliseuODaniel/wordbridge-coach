//! Numerical parity cross-validation between Rust `wb_core::fsrs` and
//! Python `fsrs==6.3.0` (`api/.venv/Scripts/python.exe`).

use chrono::{Duration, TimeZone, Utc};
use serde::Deserialize;
use std::path::PathBuf;
use std::process::Command;
use wb_core::fsrs::{FsrsCardState, FsrsScheduler, Rating};

#[derive(Debug, Deserialize)]
struct PyStep {
    state: String,
    stability: f64,
    difficulty: f64,
    retrievability_before: f64,
    next_interval_days: f64,
}

#[derive(Debug, Deserialize)]
struct PyTrace {
    scenario: String,
    steps: Vec<PyStep>,
}

fn python_exe_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("api")
        .join(".venv")
        .join("Scripts")
        .join("python.exe")
}

#[test]
fn fsrs6_matches_python_fsrs_6_3_0_within_1e_3() {
    let py = python_exe_path();
    assert!(
        py.exists(),
        "Expected Python venv at {} for FSRS-6 parity verification",
        py.display()
    );

    let script = r#"
import json
from datetime import datetime, timedelta, timezone
from fsrs import Scheduler, Card, Rating, State

sched = Scheduler(enable_fuzzing=False)

scenarios = [
    ("good_learning_then_review_and_lapse", [
        (3, 0),          # Good at t0 -> learning step 1 (10m)
        (3, 600),        # Good at +10m (same-day) -> review
        (3, 86400 * 3),  # Good after 3 days
        (4, 86400 * 8),  # Easy after 8 days
        (2, 86400 * 15), # Hard after 15 days
        (1, 86400 * 20), # Again (lapse) -> relearning
        (3, 600),        # Good at +10m (same-day) -> back to review
        (3, 86400 * 5),  # Good after 5 days
    ]),
    ("again_and_hard_in_learning", [
        (1, 0),          # Again at t0
        (2, 60),         # Hard at +1m (same-day)
        (3, 330),        # Good at +5.5m (same-day)
        (4, 600),        # Easy at +10m -> review
        (3, 86400 * 4),  # Good after 4 days
    ]),
]

state_names = {
    State.Learning: "learning",
    State.Review: "review",
    State.Relearning: "relearning",
}

results = []
for name, events in scenarios:
    card = Card()
    t = datetime(2026, 1, 1, 12, 0, 0, tzinfo=timezone.utc)
    steps = []
    for rating_val, delta_secs in events:
        t = t + timedelta(seconds=delta_secs)
        r_before = float(sched.get_card_retrievability(card, current_datetime=t))
        card, _ = sched.review_card(card, Rating(rating_val), review_datetime=t)
        interval_days = (card.due - t).total_seconds() / 86400.0
        steps.append({
            "state": state_names[card.state],
            "stability": float(card.stability),
            "difficulty": float(card.difficulty),
            "retrievability_before": r_before,
            "next_interval_days": float(interval_days),
        })
    results.append({"scenario": name, "steps": steps})

print(json.dumps(results))
"#;

    let output = Command::new(&py)
        .arg("-c")
        .arg(script)
        .output()
        .expect("failed to execute python fsrs parity script");

    assert!(
        output.status.success(),
        "python parity script failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );

    let traces: Vec<PyTrace> =
        serde_json::from_slice(&output.stdout).expect("invalid JSON from python parity script");

    let scenarios: Vec<(&str, Vec<(u8, i64)>)> = vec![
        (
            "good_learning_then_review_and_lapse",
            vec![
                (3, 0),
                (3, 600),
                (3, 86_400 * 3),
                (4, 86_400 * 8),
                (2, 86_400 * 15),
                (1, 86_400 * 20),
                (3, 600),
                (3, 86_400 * 5),
            ],
        ),
        (
            "again_and_hard_in_learning",
            vec![(1, 0), (2, 60), (3, 330), (4, 600), (3, 86_400 * 4)],
        ),
    ];

    let scheduler = FsrsScheduler::default();
    let tol = 1e-3;
    let mut max_s_err = 0.0f64;
    let mut max_d_err = 0.0f64;
    let mut max_r_err = 0.0f64;
    let mut max_i_err = 0.0f64;

    for ((name, events), py_trace) in scenarios.into_iter().zip(traces) {
        assert_eq!(name, py_trace.scenario);
        let mut t = Utc.with_ymd_and_hms(2026, 1, 1, 12, 0, 0).unwrap();
        let mut card = FsrsCardState::new_card(t);

        for (idx, ((rating_u8, delta_secs), py_step)) in
            events.into_iter().zip(py_trace.steps).enumerate()
        {
            t += Duration::seconds(delta_secs);
            let rating = Rating::from_u8(rating_u8).unwrap();
            let outcome = scheduler.review(&card, rating, t);

            let s_err = (outcome.stability_after - py_step.stability).abs();
            let d_err = (outcome.difficulty_after - py_step.difficulty).abs();
            let r_err = (outcome.retrievability_before - py_step.retrievability_before).abs();
            let i_err = (outcome.scheduled_days - py_step.next_interval_days).abs();

            max_s_err = max_s_err.max(s_err);
            max_d_err = max_d_err.max(d_err);
            max_r_err = max_r_err.max(r_err);
            max_i_err = max_i_err.max(i_err);

            assert_eq!(
                outcome.card.state.as_str(),
                py_step.state,
                "scenario={name} step={idx} state mismatch"
            );
            assert!(
                s_err <= tol,
                "scenario={name} step={idx} S mismatch: rs={} py={} err={s_err}",
                outcome.stability_after,
                py_step.stability
            );
            assert!(
                d_err <= tol,
                "scenario={name} step={idx} D mismatch: rs={} py={} err={d_err}",
                outcome.difficulty_after,
                py_step.difficulty
            );
            assert!(
                r_err <= tol,
                "scenario={name} step={idx} R mismatch: rs={} py={} err={r_err}",
                outcome.retrievability_before,
                py_step.retrievability_before
            );
            assert!(
                i_err <= tol,
                "scenario={name} step={idx} interval mismatch: rs={} py={} err={i_err}",
                outcome.scheduled_days,
                py_step.next_interval_days
            );

            card = outcome.card;
        }
    }

    println!(
        "FSRS-6 parity max deltas vs fsrs==6.3.0: S={max_s_err:.3e}, D={max_d_err:.3e}, R={max_r_err:.3e}, interval_days={max_i_err:.3e}"
    );
    assert!(max_s_err <= tol);
    assert!(max_d_err <= tol);
    assert!(max_r_err <= tol);
    assert!(max_i_err <= tol);
}
