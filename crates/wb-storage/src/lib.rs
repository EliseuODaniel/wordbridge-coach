//! Embedded SQLite + FTS5 storage layer for WordBridge Coach v2.

pub mod assistant;
pub mod db;
pub mod error;
pub mod migrations;
pub mod profiles;
pub mod progress;
pub mod readings;
pub mod seed;
pub mod study;

pub use db::{BackupReceipt, Database};
pub use error::{Result, StorageError};
pub use seed::{seed_from_dir, SeedReport};

/// Storage crate version identifier.
pub const STORAGE_VERSION: &str = env!("CARGO_PKG_VERSION");

/// Verify bundled SQLite version is accessible.
pub fn sqlite_version() -> &'static str {
    rusqlite::version()
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::time::Instant;

    use super::*;
    use crate::assistant::{
        append_message, approve_proposal, create_proposal, create_thread,
        get_mcp_audit_by_idempotency_key, get_thread_detail, record_mcp_audit, reject_proposal,
        AppendMessageInput, CreateProposalInput, CreateThreadInput, RecordMcpAuditInput,
    };
    use crate::profiles::{
        create_profile, export_profile_json, get_active_profile, list_profiles,
        switch_active_profile, update_profile, CreateProfileInput, UpdateProfileInput,
    };
    use crate::progress::{
        get_calibration_events, get_competency_tree, get_curriculum_coverage, get_progress_report,
        get_today_summary, list_content_packs, list_missions,
    };
    use crate::readings::{
        create_reading, get_learner_lemma_statuses, list_readings, mine_sentence_card,
        CreateReadingInput, MineSentenceInput,
    };
    use crate::study::{
        create_custom_session, get_study_next, search_lexicon_fts, submit_answer, StudyMode,
        StudyNextRequest, SubmitAnswerRequest,
    };

    fn repo_data_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("data")
    }

    fn temp_db_path(label: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "wb-storage-test-{label}-{}.db",
            uuid::Uuid::new_v4()
        ))
    }

    fn cleanup_sqlite_files(path: &std::path::Path) {
        let _ = std::fs::remove_file(path);
        let wal = PathBuf::from(format!("{}-wal", path.display()));
        let shm = PathBuf::from(format!("{}-shm", path.display()));
        let _ = std::fs::remove_file(wal);
        let _ = std::fs::remove_file(shm);
    }

    #[test]
    fn bundled_sqlite_is_available() {
        assert!(!sqlite_version().is_empty());
    }

    #[test]
    fn pragmas_and_migrations_are_idempotent() {
        let db_path = temp_db_path("pragmas");
        let db = Database::open(&db_path).expect("open db");

        db.with_conn(|conn| {
            let journal: String =
                conn.query_row("PRAGMA journal_mode;", [], |r| r.get(0))?;
            assert_eq!(journal.to_ascii_lowercase(), "wal");
            let fk: i64 = conn.query_row("PRAGMA foreign_keys;", [], |r| r.get(0))?;
            assert_eq!(fk, 1);
            let timeout: i64 = conn.query_row("PRAGMA busy_timeout;", [], |r| r.get(0))?;
            assert_eq!(timeout, 5000);
            Ok(())
        })
        .expect("check pragmas");

        // Re-running migrations applies 0 new migrations.
        let newly_applied = db.run_migrations().expect("re-run migrations");
        assert_eq!(newly_applied, 0);

        drop(db);
        cleanup_sqlite_files(&db_path);
    }

    #[test]
    fn idempotent_double_seed_exact_counts_and_zero_duplicates() {
        let db_path = temp_db_path("double-seed");
        let db = Database::open(&db_path).expect("open db");
        let data_dir = repo_data_dir();

        // Run 1: seeds everything cleanly.
        let r1 = seed_from_dir(&db, &data_dir).expect("first seed");
        assert_eq!(r1.words_seeded, 524);
        assert_eq!(r1.words_total, 524);
        assert_eq!(r1.sentences_seeded, 2096);
        assert_eq!(r1.sentences_total, 2096);
        assert_eq!(r1.ngsl_loaded, 2809);
        assert_eq!(r1.frequency_ranks_seeded, 10_000);
        assert_eq!(r1.frequency_ranks_total, 10_000);
        assert_eq!(r1.competencies_seeded, 18);
        assert_eq!(r1.competencies_total, 18);
        assert_eq!(r1.prerequisite_edges_seeded, 16);
        assert_eq!(r1.prerequisite_edges_total, 16);
        assert_eq!(r1.readings_seeded, 6);
        assert_eq!(r1.readings_total, 6);
        assert_eq!(r1.missions_seeded, 8);
        assert_eq!(r1.missions_total, 8);
        assert!(r1.default_profile_created);

        // Default profile `eliseu` exists and is active.
        let active = get_active_profile(&db).expect("active profile");
        assert_eq!(active.name, "eliseu");
        assert!(active.is_active);

        // Run 2: MUST insert 0 duplicates.
        let r2 = seed_from_dir(&db, &data_dir).expect("second seed");
        assert_eq!(r2.words_seeded, 0);
        assert_eq!(r2.sentences_seeded, 0);
        assert_eq!(r2.frequency_ranks_seeded, 0);
        assert_eq!(r2.competencies_seeded, 0);
        assert_eq!(r2.prerequisite_edges_seeded, 0);
        assert_eq!(r2.readings_seeded, 0);
        assert_eq!(r2.missions_seeded, 0);
        assert!(!r2.default_profile_created);

        // Totals remain exact.
        assert_eq!(r2.words_total, 524);
        assert_eq!(r2.sentences_total, 2096);
        assert_eq!(r2.frequency_ranks_total, 10_000);
        assert_eq!(r2.competencies_total, 18);
        assert_eq!(r2.prerequisite_edges_total, 16);
        assert_eq!(r2.readings_total, 6);

        drop(db);
        cleanup_sqlite_files(&db_path);
    }

    #[test]
    fn seed_fails_closed_on_sha256_mismatch() {
        let db = Database::open_in_memory().expect("in-memory db");
        let tmp_data = std::env::temp_dir().join(format!(
            "wb-storage-tamper-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&tmp_data).expect("create temp data dir");

        let real_data = repo_data_dir();
        std::fs::copy(
            real_data.join("everyday_en_v3.manifest.json"),
            tmp_data.join("everyday_en_v3.manifest.json"),
        )
        .expect("copy manifest");
        std::fs::write(tmp_data.join("everyday_en_v3.json"), b"{\"tampered\":true}")
            .expect("write tampered artifact");

        let err = seed_from_dir(&db, &tmp_data).expect_err("must fail closed");
        assert!(
            matches!(err, StorageError::ChecksumMismatch { .. }),
            "expected ChecksumMismatch, got {err:?}"
        );

        let _ = std::fs::remove_dir_all(&tmp_data);
    }

    #[test]
    fn fts5_search_is_accurate_and_fast() {
        let db = Database::open_in_memory().expect("in-memory db");
        seed_from_dir(&db, &repo_data_dir()).expect("seed");

        let start = Instant::now();
        let hits = search_lexicon_fts(&db, "good", None, None, 10).expect("fts search");
        let elapsed_ms = start.elapsed().as_secs_f64() * 1000.0;

        assert!(!hits.is_empty(), "expected FTS5 hits for 'good'");
        assert!(hits.iter().any(|h| h.lemma == "good"));
        // Even in debug mode on CI/Windows, local FTS5 over 524 entries should be very fast.
        assert!(
            elapsed_ms < 25.0,
            "FTS5 search unexpectedly slow: {elapsed_ms:.2}ms"
        );

        // Portuguese gloss search with diacritics / punctuation safety.
        let pt_hits =
            search_lexicon_fts(&db, "bom! (teste?)", None, None, 5).expect("safe punctuation fts");
        assert!(pt_hits.len() <= 5);
    }

    #[test]
    fn fsrs_study_loop_anti_repetition_and_persistence() {
        let db = Database::open_in_memory().expect("in-memory db");
        seed_from_dir(&db, &repo_data_dir()).expect("seed");
        let profile = get_active_profile(&db).expect("active profile");

        // Fetch next study item (auto mode materializes new cards).
        let queue = get_study_next(
            &db,
            &StudyNextRequest {
                profile_id: profile.id.clone(),
                mode: StudyMode::Auto,
                mission_id: None,
                custom_session_id: None,
                last_sentence_id: None,
                limit: 3,
            },
        )
        .expect("study next");

        assert_eq!(queue.items.len(), 3);
        let first = &queue.items[0];
        assert!(!first.distractors.is_empty());
        assert!(first.prompt_en.contains("_____"));

        // Submit exact answer and verify FSRS-6 + review_logs + learning_events + skill_edges.
        let result = submit_answer(
            &db,
            &SubmitAnswerRequest {
                profile_id: profile.id.clone(),
                card_id: first.card_id.clone(),
                mode: "cloze".to_string(),
                response_text: Some(first.cloze_target.clone()),
                rating: Some(3),
                latency_ms: 1450,
                hints_used: 0,
                attempts: 1,
            },
        )
        .expect("submit answer");

        assert!(result.accepted);
        assert_eq!(result.applied_rating, 3);
        assert!(result.stability > 0.0);

        // Verify custom session mode.
        let csess_id = create_custom_session(
            &db,
            &profile.id,
            "focus drill",
            &[queue.items[1].card_id.clone()],
        )
        .expect("custom session");
        let custom_q = get_study_next(
            &db,
            &StudyNextRequest {
                profile_id: profile.id.clone(),
                mode: StudyMode::Custom,
                mission_id: None,
                custom_session_id: Some(csess_id),
                last_sentence_id: Some(first.sentence_id.clone()),
                limit: 5,
            },
        )
        .expect("custom next");
        assert_eq!(custom_q.items.len(), 1);
        assert_eq!(custom_q.items[0].card_id, queue.items[1].card_id);

        // Verify progress read models reflect the review.
        let cal_events = get_calibration_events(&db, &profile.id, 30).expect("cal events");
        assert_eq!(cal_events.len(), 1);

        let comps = get_competency_tree(&db, &profile.id).expect("competencies");
        assert_eq!(comps.len(), 18);

        let coverage = get_curriculum_coverage(&db, &profile.id).expect("coverage");
        assert_eq!(coverage.curated_words, 524);
        assert_eq!(coverage.curated_sentences, 2096);
        assert_eq!(coverage.frequency_ranks_total, 10_000);

        let packs = list_content_packs(&db).expect("packs");
        assert_eq!(packs.len(), 4);

        let today = get_today_summary(&db, &profile.id).expect("today");
        assert_eq!(today.reviewed_today, 1);

        let report = get_progress_report(&db, &profile.id, 30).expect("progress report");
        assert_eq!(report.total_reviews, 1);
        assert!(!report.skill_graph.is_empty());

        let missions = list_missions(&db, &profile.id, None, None).expect("missions");
        assert_eq!(missions.len(), 8);
    }

    #[test]
    fn readings_crud_lemma_status_and_atomic_sentence_mining() {
        let db = Database::open_in_memory().expect("in-memory db");
        seed_from_dir(&db, &repo_data_dir()).expect("seed");
        let profile = get_active_profile(&db).expect("active profile");

        let starters = list_readings(&db, &profile.id, None, None).expect("list starters");
        assert_eq!(starters.len(), 6);

        let created = create_reading(
            &db,
            CreateReadingInput {
                profile_id: Some(profile.id.clone()),
                title: "Standup Practice".to_string(),
                cefr_level: "A2".to_string(),
                domain: "work_standup".to_string(),
                body: "Yesterday we shipped the patch and cleared a critical blocker.".to_string(),
                glossary: [("blocker".to_string(), "impedimento".to_string())]
                    .into_iter()
                    .collect(),
                source: "imported".to_string(),
            },
        )
        .expect("create reading");

        let statuses = get_learner_lemma_statuses(
            &db,
            &profile.id,
            &["the".to_string(), "blocker".to_string()],
        )
        .expect("lemma statuses");
        assert_eq!(statuses["the"].status, "known");
        assert_eq!(statuses["blocker"].status, "unknown");

        let mined = mine_sentence_card(
            &db,
            MineSentenceInput {
                profile_id: profile.id.clone(),
                reading_id: Some(created.id.clone()),
                sentence_text: "Yesterday we shipped the patch and cleared a critical blocker."
                    .to_string(),
                target_lemma: "blocker".to_string(),
                pt_br_gloss: "impedimento".to_string(),
                translation_pt: "Ontem lançamos o patch e removemos um impedimento crítico."
                    .to_string(),
            },
        )
        .expect("mine sentence");

        assert_eq!(mined.target_lemma, "blocker");
        assert!(!mined.card_id.is_empty());

        // After mining, `blocker` is now in learner's FSRS deck (`learning`).
        let statuses_after =
            get_learner_lemma_statuses(&db, &profile.id, &["blocker".to_string()])
                .expect("statuses after mine");
        assert_eq!(statuses_after["blocker"].status, "learning");
    }

    #[test]
    fn profiles_crud_export_and_vacuum_into_backup_integrity_ok() {
        let db_path = temp_db_path("backup-src");
        let backup_path = temp_db_path("backup-dest");
        let db = Database::open(&db_path).expect("open db");
        seed_from_dir(&db, &repo_data_dir()).expect("seed");

        // Create second profile, switch to it, update intensity & theme.
        let p2 = create_profile(
            &db,
            CreateProfileInput {
                name: "Ana".to_string(),
                native_lang: "pt-BR".to_string(),
                target_lang: "en".to_string(),
                cefr_target: "A2".to_string(),
                daily_new_limit: 10,
                daily_review_limit: 80,
                desired_retention: 0.90,
                intensity: "light".to_string(),
                theme: "sepia".to_string(),
            },
        )
        .expect("create profile");
        assert_eq!(list_profiles(&db).expect("list").len(), 2);

        let switched = switch_active_profile(&db, &p2.id).expect("switch");
        assert!(switched.is_active);
        let updated = update_profile(
            &db,
            &p2.id,
            UpdateProfileInput {
                intensity: Some("intensive".to_string()),
                theme: Some("obsidian".to_string()),
                ..Default::default()
            },
        )
        .expect("update");
        assert_eq!(updated.intensity, "intensive");
        assert_eq!(updated.theme, "obsidian");

        // Export JSON (wordbridge-export-v2, no secrets).
        let exported = export_profile_json(&db, &p2.id).expect("export");
        assert_eq!(exported.schema_version, "wordbridge-export-v2");
        assert_eq!(exported.profile.id, p2.id);

        // Verified VACUUM INTO backup + PRAGMA integrity_check == ok.
        let receipt = db.backup_to(&backup_path).expect("backup_to");
        assert!(receipt.integrity_ok);
        assert!(receipt.size_bytes > 0);
        assert!(backup_path.exists());

        // Verify backup database actually contains the 524 seeded words.
        let restored = Database::open(&backup_path).expect("open backup");
        let words: i64 = restored
            .with_conn(|c| Ok(c.query_row("SELECT COUNT(*) FROM lexicon_entries", [], |r| r.get(0))?))
            .expect("count restored words");
        assert_eq!(words, 524);

        drop(restored);
        drop(db);
        cleanup_sqlite_files(&db_path);
        cleanup_sqlite_files(&backup_path);
    }

    #[test]
    fn assistant_threads_visual_blocks_proposals_and_mcp_idempotency() {
        let db = Database::open_in_memory().expect("in-memory db");
        seed_from_dir(&db, &repo_data_dir()).expect("seed");
        let profile = get_active_profile(&db).expect("active profile");

        let thread = create_thread(
            &db,
            CreateThreadInput {
                profile_id: profile.id.clone(),
                title: "Standup coaching".to_string(),
                context: serde_json::json!({"screen": "today"}),
            },
        )
        .expect("create thread");

        let msg = append_message(
            &db,
            AppendMessageInput {
                thread_id: thread.id.clone(),
                role: "assistant".to_string(),
                content: "Here is your retention summary.".to_string(),
                visual_blocks: vec![serde_json::json!({
                    "version": 1,
                    "kind": "metrics",
                    "title": "Weekly Retention",
                    "items": [{"label": "Observed", "value": "91%", "tone": "positive"}]
                })],
                tool_calls: vec![serde_json::json!({"name": "get_weak_words", "ok": true})],
                model: Some("qwen2.5:7b-instruct".to_string()),
                latency_ms: 210,
            },
        )
        .expect("append message");
        assert_eq!(msg.visual_blocks.len(), 1);

        // Approve proposal -> creates custom mission.
        let prop1 = create_proposal(
            &db,
            CreateProposalInput {
                thread_id: thread.id.clone(),
                message_id: Some(msg.id.clone()),
                profile_id: profile.id.clone(),
                proposal_type: "create_mission".to_string(),
                title: "Blocker Reporting".to_string(),
                summary: "Short standup mission.".to_string(),
                payload: serde_json::json!({
                    "title": "Blocker Reporting",
                    "description": "Report blockers clearly.",
                    "cefr_level": "A2",
                    "domain": "work_standup",
                    "target_lemmas": ["blocker", "update"]
                }),
            },
        )
        .expect("create proposal 1");

        let approved = approve_proposal(&db, &prop1.id).expect("approve proposal");
        assert_eq!(approved.status, "approved");
        assert!(approved.applied_result.is_some());

        // Reject second proposal.
        let prop2 = create_proposal(
            &db,
            CreateProposalInput {
                thread_id: thread.id.clone(),
                message_id: None,
                profile_id: profile.id.clone(),
                proposal_type: "sentence_variants".to_string(),
                title: "Extra variants".to_string(),
                summary: "3 variants".to_string(),
                payload: serde_json::json!({"lemma": "good"}),
            },
        )
        .expect("create proposal 2");
        let rejected = reject_proposal(&db, &prop2.id).expect("reject proposal");
        assert_eq!(rejected.status, "rejected");

        let detail = get_thread_detail(&db, &thread.id).expect("thread detail");
        assert_eq!(detail.messages.len(), 1);
        assert_eq!(detail.proposals.len(), 2);

        // MCP audit idempotency key deduplication.
        let r1 = record_mcp_audit(
            &db,
            RecordMcpAuditInput {
                idempotency_key: Some("idem-123".to_string()),
                profile_id: Some(profile.id.clone()),
                tool_name: "create_study_mission".to_string(),
                arguments: serde_json::json!({"title": "Test"}),
                result: serde_json::json!({"ok": true}),
                ok: true,
                latency_ms: 12,
            },
        )
        .expect("record audit 1");
        let r2 = record_mcp_audit(
            &db,
            RecordMcpAuditInput {
                idempotency_key: Some("idem-123".to_string()),
                profile_id: Some(profile.id),
                tool_name: "create_study_mission".to_string(),
                arguments: serde_json::json!({"title": "Test"}),
                result: serde_json::json!({"ok": true}),
                ok: true,
                latency_ms: 99,
            },
        )
        .expect("record audit 2");
        assert_eq!(r1.id, r2.id);
        assert!(get_mcp_audit_by_idempotency_key(&db, "idem-123")
            .expect("lookup")
            .is_some());
    }
}
