import api from './apiClient';

export interface CourseGoalCapability {
  rank: number;
  frequency_lexicon_count: number;
  deliverable_word_count: number;
  content_gap_count: number;
  content_status: 'ready' | 'partial' | 'unavailable';
}

export interface CourseLanguageCapability {
  code: string;
  name: string;
  course_available: boolean;
  frequency_lexicon_count: number;
  deliverable_word_count: number;
  deliverable_sentence_count: number;
  max_deliverable_rank: number | null;
  goals: CourseGoalCapability[];
}

export interface CourseCapabilities {
  schema_version: string;
  languages: CourseLanguageCapability[];
  goal_kind: 'frequency_rank_target';
  availability_claim: 'local_deliverable_content_not_language_proficiency';
}

export const courseCapabilitiesApi = {
  get: async (): Promise<CourseCapabilities> => {
    const response = await api.get('/api/v1/course-capabilities');
    return response.data;
  },
};
