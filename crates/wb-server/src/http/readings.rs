//! Readings (`i+1` comprehensible input analysis & 1-click sentence mining).

use std::collections::HashSet;

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};
use wb_core::pedagogy::Strand;
use wb_core::reader::{analyze_reading_text, simple_lemma, TokenKnowledgeStatus};
use wb_storage::profiles::{get_profile, resolve_profile_id};
use wb_storage::readings::{
    create_reading, get_learner_lemma_statuses, get_reading, list_readings, mine_sentence_card,
    CreateReadingInput, MineSentenceInput,
};
use wb_storage::strands::log_strand_activity;
use wb_storage::study::{
    get_due_queue, get_study_next, get_weak_words, StudyMode, StudyNextRequest,
};

use crate::ai_gateway::{GenerateStoryRequest, StoryTargetLemma};
use crate::error::ApiResult;
use crate::state::AppState;

#[derive(Debug, Deserialize)]
pub struct ListReadingsQuery {
    pub profile_id: Option<String>,
    pub cefr: Option<String>,
    pub cefr_level: Option<String>,
    pub domain: Option<String>,
}

/// `GET /api/v1/readings`
pub async fn list(
    State(state): State<AppState>,
    Query(query): Query<ListReadingsQuery>,
) -> ApiResult<Json<Value>> {
    let profile_id = resolve_profile_id(&state.db, query.profile_id.as_deref())?;
    let cefr = query.cefr.or(query.cefr_level);
    let readings = list_readings(&state.db, &profile_id, cefr.as_deref(), query.domain.as_deref())?;
    Ok(Json(json!({ "readings": readings })))
}

/// `POST /api/v1/readings`
pub async fn create(
    State(state): State<AppState>,
    Json(mut input): Json<CreateReadingInput>,
) -> ApiResult<impl IntoResponse> {
    let profile_id = resolve_profile_id(&state.db, input.profile_id.as_deref())?;
    input.profile_id = Some(profile_id);
    let reading = create_reading(&state.db, input)?;
    Ok((StatusCode::CREATED, Json(json!({ "reading": reading }))))
}

#[derive(Debug, Deserialize)]
pub struct AnalyzeQuery {
    pub profile_id: Option<String>,
}

/// `GET /api/v1/readings/{id}/analyze`
pub async fn analyze(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(query): Query<AnalyzeQuery>,
) -> ApiResult<Json<Value>> {
    let profile_id = resolve_profile_id(&state.db, query.profile_id.as_deref())?;
    let reading = get_reading(&state.db, &id)?;

    // Gather candidate surface words & lemmas to query familiarity statuses in one batch.
    let mut lookup_lemmas = Vec::new();
    let mut seen = HashSet::new();
    for raw_word in reading.body.split(|c: char| !c.is_ascii_alphabetic()) {
        if raw_word.is_empty() {
            continue;
        }
        let lower = raw_word.to_ascii_lowercase();
        let lem = simple_lemma(&lower);
        if seen.insert(lower.clone()) {
            lookup_lemmas.push(lower);
        }
        if seen.insert(lem.clone()) {
            lookup_lemmas.push(lem);
        }
    }

    let statuses = get_learner_lemma_statuses(&state.db, &profile_id, &lookup_lemmas)?;
    let mut known_set = HashSet::new();
    let mut learning_set = HashSet::new();
    for (lemma, info) in &statuses {
        match info.status.as_str() {
            "known" => {
                known_set.insert(lemma.clone());
            }
            "learning" => {
                learning_set.insert(lemma.clone());
            }
            _ => {}
        }
    }

    let analysis = analyze_reading_text(&reading.body, &known_set, &learning_set);

    let tokens: Vec<Value> = analysis
        .tokens
        .iter()
        .map(|tok| {
            let info = statuses
                .get(&tok.lemma)
                .or_else(|| statuses.get(&tok.surface.to_ascii_lowercase()));
            let gloss = info
                .and_then(|i| i.pt_br_gloss.clone())
                .or_else(|| reading.glossary.get(&tok.lemma).cloned())
                .or_else(|| reading.glossary.get(&tok.surface.to_ascii_lowercase()).cloned());
            let status_str = match tok.status {
                TokenKnowledgeStatus::Known => "known",
                TokenKnowledgeStatus::Learning => "learning",
                TokenKnowledgeStatus::Unknown => "unknown",
            };
            json!({
                "surface": tok.surface,
                "lemma": tok.lemma,
                "status": status_str,
                "lexicon_entry_id": info.and_then(|i| i.lexicon_entry_id.clone()),
                "pt_br_gloss": gloss,
                "cefr_level": info.and_then(|i| i.cefr_level.clone()),
                "sentence_index": tok.sentence_index,
                "start_byte": tok.start_byte,
                "end_byte": tok.end_byte,
            })
        })
        .collect();

    let sentences: Vec<Value> = analysis
        .sentences
        .iter()
        .map(|s| {
            json!({
                "index": s.index,
                "text_en": s.text_en,
                "start_byte": s.start_byte,
                "end_byte": s.end_byte,
                "unknown_lemmas": s.unknown_lemmas,
            })
        })
        .collect();

    // Log Paul Nation's "meaning_input" strand activity for reading comprehension.
    let est_secs = ((reading.word_count as f64) / 150.0 * 60.0).clamp(30.0, 300.0);
    let _ = log_strand_activity(
        &state.db,
        &profile_id,
        Strand::MeaningInput,
        est_secs,
        "reading_analyze",
    );

    Ok(Json(json!({
        "reading": {
            "id": reading.id,
            "title": reading.title,
            "cefr_level": reading.cefr_level,
            "domain": reading.domain,
            "body": reading.body,
            "glossary": reading.glossary,
            "word_count": reading.word_count,
        },
        "known_ratio": (analysis.known_ratio * 1000.0).round() / 1000.0,
        "i_plus_one_score": (analysis.i_plus_one_score * 1000.0).round() / 1000.0,
        "band": analysis.band,
        "tokens": tokens,
        "sentences": sentences,
        "chunks": analysis.chunks,
    })))
}

#[derive(Debug, Deserialize)]
pub struct MineBody {
    pub profile_id: Option<String>,
    pub sentence_text: String,
    pub target_lemma: String,
    pub pt_br_gloss: String,
    pub translation_pt: String,
}

/// `POST /api/v1/readings/{id}/mine`
pub async fn mine(
    State(state): State<AppState>,
    Path(reading_id): Path<String>,
    Json(body): Json<MineBody>,
) -> ApiResult<impl IntoResponse> {
    let profile_id = resolve_profile_id(&state.db, body.profile_id.as_deref())?;
    // Ensure reading exists.
    let _ = get_reading(&state.db, &reading_id)?;

    let mined = mine_sentence_card(
        &state.db,
        MineSentenceInput {
            profile_id,
            reading_id: Some(reading_id),
            sentence_text: body.sentence_text,
            target_lemma: body.target_lemma,
            pt_br_gloss: body.pt_br_gloss,
            translation_pt: body.translation_pt,
        },
    )?;

    Ok((StatusCode::CREATED, Json(mined)))
}

#[derive(Debug, Default, Deserialize)]
pub struct GenerateIPlus1Body {
    pub profile_id: Option<String>,
    pub domain: Option<String>,
    pub cefr_level: Option<String>,
    pub topic: Option<String>,
    pub provider: Option<String>,
}

/// `POST /api/v1/readings/generate-i-plus-1` (`201 Created`)
///
/// Pulls 5–8 due/weak FSRS lemmas for the profile, calls `AiGateway::generate_i_plus_1_story`,
/// persists into `reading_texts`, runs `wb_core::reader` analysis (incl. `chunks`),
/// logs `"meaning_input"` strand activity, and returns both frontend & v2.1 contract fields.
pub async fn generate_i_plus_1(
    State(state): State<AppState>,
    Json(body): Json<GenerateIPlus1Body>,
) -> ApiResult<impl IntoResponse> {
    let profile_id = resolve_profile_id(&state.db, body.profile_id.as_deref())?;
    let profile = get_profile(&state.db, &profile_id)?;
    let cefr_level = body
        .cefr_level
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| profile.cefr_target.clone());
    let domain = body
        .domain
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "everyday".to_string());

    // Collect 5–8 due/weak FSRS lemmas for this profile.
    let mut target_lemmas: Vec<StoryTargetLemma> = Vec::new();
    let mut seen_lemmas: HashSet<String> = HashSet::new();

    if let Ok(weak) = get_weak_words(&state.db, &profile_id, 6) {
        for w in weak {
            if seen_lemmas.insert(w.lemma.to_ascii_lowercase()) {
                target_lemmas.push(StoryTargetLemma {
                    lemma: w.lemma,
                    pt_br_gloss: w.pt_br_gloss,
                });
            }
        }
    }
    if target_lemmas.len() < 8 {
        if let Ok(due) = get_due_queue(&state.db, &profile_id, None, 8) {
            for d in due {
                if target_lemmas.len() >= 8 {
                    break;
                }
                if seen_lemmas.insert(d.lemma.to_ascii_lowercase()) {
                    target_lemmas.push(StoryTargetLemma {
                        lemma: d.lemma,
                        pt_br_gloss: d.pt_br_gloss,
                    });
                }
            }
        }
    }
    if target_lemmas.len() < 5 {
        if let Ok(queue) = get_study_next(
            &state.db,
            &StudyNextRequest {
                profile_id: profile_id.clone(),
                mode: StudyMode::All,
                mission_id: None,
                custom_session_id: None,
                last_sentence_id: None,
                limit: 8,
            },
        ) {
            for item in queue.items {
                if target_lemmas.len() >= 8 {
                    break;
                }
                if seen_lemmas.insert(item.lemma.to_ascii_lowercase()) {
                    target_lemmas.push(StoryTargetLemma {
                        lemma: item.lemma,
                        pt_br_gloss: item.pt_br_gloss,
                    });
                }
            }
        }
    }

    let generated = state
        .ai
        .generate_i_plus_1_story(&GenerateStoryRequest {
            cefr_level: cefr_level.clone(),
            domain: domain.clone(),
            topic: body.topic,
            target_lemmas,
            provider_override: body.provider,
        })
        .await;

    let saved = create_reading(
        &state.db,
        CreateReadingInput {
            profile_id: Some(profile_id.clone()),
            title: generated.title,
            cefr_level: generated.cefr_level,
            domain: generated.domain,
            body: generated.body,
            glossary: generated.glossary,
            source: "ai_i_plus_1".to_string(),
        },
    )?;

    // Run i+1 analysis (incl. chunks) on the newly generated story.
    let mut lookup_lemmas = Vec::new();
    let mut seen = HashSet::new();
    for raw_word in saved.body.split(|c: char| !c.is_ascii_alphabetic()) {
        if raw_word.is_empty() {
            continue;
        }
        let lower = raw_word.to_ascii_lowercase();
        let lem = simple_lemma(&lower);
        if seen.insert(lower.clone()) {
            lookup_lemmas.push(lower);
        }
        if seen.insert(lem.clone()) {
            lookup_lemmas.push(lem);
        }
    }
    let statuses = get_learner_lemma_statuses(&state.db, &profile_id, &lookup_lemmas)?;
    let mut known_set = HashSet::new();
    let mut learning_set = HashSet::new();
    for (lemma, info) in &statuses {
        match info.status.as_str() {
            "known" => {
                known_set.insert(lemma.clone());
            }
            "learning" => {
                learning_set.insert(lemma.clone());
            }
            _ => {}
        }
    }
    let analysis = analyze_reading_text(&saved.body, &known_set, &learning_set);

    let est_secs = ((saved.word_count as f64) / 150.0 * 60.0).clamp(45.0, 300.0);
    let _ = log_strand_activity(
        &state.db,
        &profile_id,
        Strand::MeaningInput,
        est_secs,
        "reading_generate_i_plus_1",
    );

    let known_ratio = (analysis.known_ratio * 1000.0).round() / 1000.0;
    let coverage_pct = (analysis.comprehensibility_pct * 10.0).round() / 10.0;

    Ok((
        StatusCode::CREATED,
        Json(json!({
            "reading": {
                "id": saved.id,
                "title": saved.title,
                "cefr_level": saved.cefr_level,
                "domain": saved.domain,
                "word_count": saved.word_count,
                "source": saved.source,
                "known_ratio": known_ratio,
                "unknown_count": analysis.unique_unknown_lemmas.len(),
                "created_at": saved.created_at,
                "body": saved.body,
                "glossary": saved.glossary,
            },
            "woven_lemmas": generated.target_lemmas_used,
            "target_lemmas_used": generated.target_lemmas_used,
            "coverage_pct": coverage_pct,
            "provider": generated.provider,
            "rationale_pt": generated.rationale_pt,
            "chunks": analysis.chunks,
        })),
    ))
}
