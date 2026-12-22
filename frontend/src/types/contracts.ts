// Shared TypeScript contracts strictly matching docs/V2_CONTRACTS.md

export type AppView = 'today' | 'study' | 'reader' | 'speak' | 'progress';

export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1';

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export interface HealthResponse {
  status: string;
  version: string;
  sqlite_version: string;
  db_ready: boolean;
  lexicon_count: number;
  uptime_seconds: number;
}

export interface RuntimeMetrics {
  uptime_seconds: number;
  db_path: string;
  db_size_bytes: number;
  lexicon_entries: number;
  total_profiles: number;
  total_reviews: number;
  tts_cache_entries: number;
  tts_cache_bytes: number;
  memory_rss_bytes: number | null;
}

export interface Profile {
  id: string;
  name: string;
  native_lang: string;
  target_lang: string;
  cefr_target: string;
  daily_new_limit: number;
  daily_review_limit: number;
  desired_retention: number;
  active_mission_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProfileCreateInput {
  name: string;
  native_lang?: string;
  target_lang?: string;
  cefr_target?: string;
  daily_new_limit?: number;
  daily_review_limit?: number;
  desired_retention?: number;
}

export interface ProfileUpdateInput {
  name?: string;
  cefr_target?: string;
  daily_new_limit?: number;
  daily_review_limit?: number;
  desired_retention?: number;
  active_mission_id?: string | null;
}

export interface ActiveMissionSummary {
  id: string;
  slug: string;
  title: string;
  status: 'not_started' | 'in_progress' | 'completed';
  completed_steps: number;
  total_steps: number;
  mastery_score: number;
}

export interface RecommendedReadingSummary {
  id: string;
  title: string;
  cefr_level: string;
  domain: string;
  known_ratio: number;
}

export interface WeakWordItem {
  lexicon_entry_id: string;
  lemma: string;
  pt_br_gloss: string;
  lapses: number;
  difficulty: number;
  retrievability: number;
}

export interface TodayResponse {
  profile_id: string;
  date: string;
  due_count: number;
  new_available: number;
  reviewed_today: number;
  streak_days: number;
  estimated_retention: number;
  active_mission: ActiveMissionSummary | null;
  recommended_reading: RecommendedReadingSummary | null;
  weak_words: WeakWordItem[];
}

export interface DailyActivityPoint {
  date: string;
  reviews: number;
  correct: number;
  new_cards: number;
}

export interface CefrBreakdownItem {
  cefr_level: string;
  known: number;
  total: number;
}

export interface SkillGraphItem {
  skill_key: string;
  category: 'lexicon' | 'grammar' | 'domain' | 'speech';
  mastery_score: number;
  exposure_count: number;
  error_count: number;
}

export interface CalibrationReport {
  sample_size: number;
  target_retention: number;
  observed_retention: number;
  rmse_bins: number;
  log_loss: number;
}

export interface ProgressResponse {
  profile_id: string;
  days: number;
  total_reviews: number;
  known_lemmas: number;
  learning_lemmas: number;
  average_retention: number;
  streak_days: number;
  daily_activity: DailyActivityPoint[];
  cefr_breakdown: CefrBreakdownItem[];
  skill_graph: SkillGraphItem[];
  calibration: CalibrationReport | null;
}

export interface ProfileExportResponse {
  schema_version: string;
  exported_at: string;
  profile: Profile;
  fsrs_cards: unknown[];
  review_logs: unknown[];
  readings: unknown[];
  mission_progress: unknown[];
  skill_edges: unknown[];
}

export interface BackupResponse {
  profile_id: string;
  backup_path: string;
  size_bytes: number;
  created_at: string;
}

export interface IntervalPreviews {
  again_days: number;
  hard_days: number;
  good_days: number;
  easy_days: number;
}

export interface StudyItem {
  card_id: string;
  lexicon_entry_id: string;
  sentence_id: string | null;
  card_type: 'recognition' | 'recall' | 'cloze' | 'listening' | 'speaking';
  state: 'new' | 'learning' | 'review' | 'relearning';
  lemma: string;
  display_text: string;
  ipa: string | null;
  cefr_level: string;
  domain: string;
  pt_br_gloss: string;
  definition_en: string;
  prompt_en: string;
  full_sentence_en: string;
  translation_pt: string;
  cloze_target: string;
  due_at: string;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  interval_previews: IntervalPreviews;
}

export interface StudyNextResponse {
  queue_remaining: number;
  items: StudyItem[];
}

export interface StudyAnswerRequest {
  profile_id: string;
  card_id: string;
  mode: string;
  response_text: string;
  rating?: 1 | 2 | 3 | 4;
  latency_ms: number;
}

export interface StudyAnswerResponse {
  card_id: string;
  review_log_id: string;
  accepted: boolean;
  score: number;
  feedback: string;
  expected_text: string;
  applied_rating: 1 | 2 | 3 | 4;
  next_state: string;
  stability: number;
  difficulty: number;
  scheduled_days: number;
  due_at: string;
}

export interface ReadingListItem {
  id: string;
  title: string;
  cefr_level: string;
  domain: string;
  word_count: number;
  source: string;
  known_ratio: number;
  unknown_count: number;
  created_at: string;
}

export interface ReadingToken {
  surface: string;
  lemma: string;
  status: 'known' | 'learning' | 'unknown';
  lexicon_entry_id: string | null;
  pt_br_gloss: string | null;
  cefr_level: string | null;
  sentence_index: number;
}

export interface ReadingSentence {
  index: number;
  text_en: string;
  unknown_lemmas: string[];
}

export interface ReadingAnalyzeResponse {
  reading: {
    id: string;
    title: string;
    cefr_level: string;
    domain: string;
    body: string;
    glossary: Record<string, string>;
    word_count: number;
  };
  known_ratio: number;
  i_plus_one_score: number;
  tokens: ReadingToken[];
  sentences: ReadingSentence[];
}

export interface ReadingMineRequest {
  profile_id: string;
  sentence_text: string;
  target_lemma: string;
  pt_br_gloss: string;
  translation_pt: string;
}

export interface ReadingMineResponse {
  reading_id: string;
  lexicon_entry_id: string;
  sentence_id: string;
  card_id: string;
  target_lemma: string;
}

export interface SpeechCapabilities {
  tts: {
    available: boolean;
    engine: string;
    voices: string[];
    browser_fallback: boolean;
  };
  asr: {
    available: boolean;
    engine: string;
    reason?: string;
  };
}

export interface WordDiffItem {
  expected: string;
  actual: string;
  status: 'ok' | 'mismatch' | 'missing' | 'extra';
}

export interface SpeechAssessRequest {
  profile_id: string;
  card_id?: string | null;
  reference_text: string;
  audio_base64: string | null;
  audio_mime?: string;
  transcript_override?: string | null;
}

export interface SpeechAssessResponse {
  assessment_id: string;
  reference_text: string;
  transcript: string;
  engine: string;
  wer: number;
  cer: number;
  pronunciation_score: number;
  word_diffs: WordDiffItem[];
}

export interface MissionItem {
  id: string;
  slug: string;
  title: string;
  description: string;
  cefr_level: string;
  domain: string;
  target_lemmas: string[];
  is_custom: boolean;
  progress: {
    status: 'not_started' | 'in_progress' | 'completed';
    completed_steps: number;
    total_steps: number;
    mastery_score: number;
  };
}

// wb-visual discriminated union (Section 4 of V2_CONTRACTS.md)
export type VisualTone = 'positive' | 'warning' | 'negative' | 'neutral';

export interface WbVisualMetrics {
  version: 1;
  kind: 'metrics';
  title: string;
  subtitle?: string;
  items: Array<{
    label: string;
    value: string;
    delta?: string;
    tone?: VisualTone;
  }>;
}

export interface WbVisualSteps {
  version: 1;
  kind: 'steps';
  title: string;
  subtitle?: string;
  steps: Array<{
    step: number;
    label: string;
    detail: string;
    status: 'done' | 'active' | 'pending';
  }>;
}

export interface WbVisualComparison {
  version: 1;
  kind: 'comparison';
  title: string;
  subtitle?: string;
  columns: string[];
  rows: string[][];
}

export interface WbVisualBars {
  version: 1;
  kind: 'bars';
  title: string;
  subtitle?: string;
  unit?: string;
  max?: number;
  bars: Array<{
    label: string;
    value: number;
    tone?: VisualTone;
  }>;
}

export type WbVisualBlock =
  | WbVisualMetrics
  | WbVisualSteps
  | WbVisualComparison
  | WbVisualBars;

export interface AssistantCapabilities {
  available: boolean;
  provider: string;
  base_url: string;
  model: string;
  mcp_tools_enabled: boolean;
  deterministic_fallback: boolean;
}

export interface AssistantThreadSummary {
  id: string;
  profile_id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface AssistantToolCall {
  name: string;
  arguments: Record<string, unknown>;
  ok: boolean;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'system';
  content: string;
  visual_blocks?: WbVisualBlock[];
  tool_calls?: AssistantToolCall[];
  model?: string | null;
  latency_ms?: number;
  created_at: string;
}

export interface AssistantProposal {
  id: string;
  proposal_type:
    | 'create_mission'
    | 'mine_card'
    | 'sentence_variants'
    | 'custom_session'
    | 'reading_import';
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  resolved_at?: string | null;
}

export interface AssistantThreadDetail {
  thread: AssistantThreadSummary & { context?: Record<string, unknown> };
  messages: AssistantMessage[];
  proposals: AssistantProposal[];
}

export interface AssistantTurnResponse {
  user_message: AssistantMessage;
  assistant_message: AssistantMessage;
  proposals: AssistantProposal[];
}

export interface AssistantContextSnapshot {
  view: AppView;
  label: string;
  lemma?: string;
  sentence?: string;
  readingTitle?: string;
  missionTitle?: string;
  draftPrompt?: string;
}
