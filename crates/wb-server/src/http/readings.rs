//! Readings (`i+1` comprehensible input analysis & 1-click sentence mining).

use std::collections::HashSet;

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};
use wb_core::reader::{analyze_reading_text, simple_lemma, TokenKnowledgeStatus};
use wb_storage::profiles::resolve_profile_id;
use wb_storage::readings::{
    create_reading, get_learner_lemma_statuses, get_reading, list_readings, mine_sentence_card,
    CreateReadingInput, MineSentenceInput,
};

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
