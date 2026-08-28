import api from './apiClient';

interface CardQueryParams {
  user_id?: string;
  exclude_card_id?: string;
}

export interface Gap {
  start: number;
  end: number;
}

export interface LearningContext {
  mode: string;
  cefr_level: string;
  support_level: string;
  current_focus: string;
  session_goal: string;
  topic: string;
  feedback_language: string;
  why_this_now: string;
  retention_signal?: string | null;
  review_pressure?: string | null;
  difficulty_signal?: string | null;
  recommended_pace?: string | null;
  next_mode_hint?: string | null;
  adaptive_action: string;
  mode_evidence_count: number;
  mode_success_rate?: number | null;
  vocabulary_goal_rank: number;
  frequency_lexicon_count: number;
  deliverable_word_count: number;
  independently_recalled_word_count: number;
  retained_word_count: number;
  curriculum_content_status: 'ready' | 'partial' | 'unavailable';
  curriculum_progress_claim: string;
}

export interface MicroProgress {
  current: number;
  total: number;
  new_words: number;
}

export interface PracticeCardResponse {
  card_id: string;
  word_id: string;
  sentence_id: string;
  word: string;
  sentence: string;
  gap: Gap;
  correct_answer: string;
  grammar_tag_pt: string;
  word_translation_pt: string | null;
  sentence_translation_pt: string | null;
  sentence_source?: string | null;
  is_new: boolean;
  learning_phase: 'learning' | 'relearning' | 'reviewing' | 'consolidating';
  micro_progress: MicroProgress;
  audio_word_url: string;
  audio_sentence_url: string;
  learning_context?: LearningContext | null;
  competency?: CompetencyContext | null;
  content_context: ContentContext;
}

export type HelpKind =
  | 'length_hint'
  | 'letter_hint'
  | 'word_translation'
  | 'sentence_translation'
  | 'word_audio'
  | 'sentence_audio'
  | 'answer_reveal';

export interface CompetencyContext {
  code: string;
  name: string;
  framework: string;
  framework_level: string;
  modality: string;
  can_do_descriptor: string;
  mastery_probability: number;
  confidence: number;
  observation_count: number;
  proficiency_claim: string;
}

export interface ContentContext {
  cefr_level?: string | null;
  register?: string | null;
  domain?: string | null;
  quality_status: string;
  content_version: string;
  is_contemporary: boolean;
  license_name?: string | null;
  validation_status: string;
  validation_issues: string[];
}

export interface AnswerRequest {
  answer: string;
  sentence_id?: string;
  response_time_ms: number;
  attempts?: number;
  hints_used?: number;
  help_kinds?: HelpKind[];
  mode?: 'spec4' | 'lingvist' | 'listening';
  task_type?: 'gap_recall' | 'cloze_completion' | 'listening_cloze';
  session_id?: string;
  stimulus_plays?: number;
}

export interface AnswerResponse {
  correct: boolean;
  correct_answer: string;
  sentence_full: string;
  quality: number;
  next_review_at: string;
  competency?: CompetencyContext | null;
  scheduler_shadow?: {
    version: string;
    predicted_recall_before?: number | null;
    retrievability_after: number;
    next_review_at: string;
    interval_days: number;
    production_scheduler: string;
    shadow_scheduler: string;
  } | null;
}

const buildCardQueryParams = (userId?: string, excludeCardId?: string): CardQueryParams => {
  const params: CardQueryParams = {};
  if (userId) params.user_id = userId;
  if (excludeCardId) params.exclude_card_id = excludeCardId;
  return params;
};

export const cardsApi = {
  getNextPracticeCard: async (userId?: string, excludeCardId?: string, signal?: AbortSignal): Promise<PracticeCardResponse> => {
    const response = await api.get('/api/v1/cards/next-practice', {
      params: buildCardQueryParams(userId, excludeCardId),
      signal,
    });
    return response.data;
  },

  submitAnswer: async (
    cardId: string,
    answerData: AnswerRequest,
    userId?: string,
    signal?: AbortSignal
  ): Promise<AnswerResponse> => {
    const params = userId ? { user_id: userId } : {};
    const payload = {
      ...answerData,
      attempts: answerData.attempts ?? 1,
      hints_used: answerData.hints_used ?? 0,
    };
    const response = await api.post(`/api/v1/cards/${cardId}/answer`, payload, { params, signal });
    return response.data;
  },
};
