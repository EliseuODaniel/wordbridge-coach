import api from './apiClient';

export type PlacementModality = 'reading' | 'listening' | 'writing' | 'speaking';

export interface PlacementResponse {
  id: string;
  user_id: string;
  assessment_version: string;
  status: 'completed';
  self_report: Record<PlacementModality, number>;
  modality_scores: Record<PlacementModality, number>;
  provisional_cefr: string;
  confidence: number;
  objective_evidence_count: number;
  evidence_basis: string;
  certification_claim: false;
  completed_at: string;
}

export interface CommunicationMission {
  id: string;
  title: string;
  scenario: string;
  learner_role: string;
  coach_role: string;
  mission_type: 'interaction' | 'mediation';
  cefr_level: string;
  target_skill_code: string;
  can_do: string;
  learning_goal: string;
  expected_intent: string;
  success_criteria: string[];
  opening: string;
}

export interface CommunicationMissionCatalog {
  catalog_version: string;
  missions: CommunicationMission[];
}

export const learningApi = {
  listMissions: async (signal?: AbortSignal): Promise<CommunicationMissionCatalog> => {
    const response = await api.get('/api/v1/learning/missions', { signal });
    return response.data;
  },
  getPlacement: async (userId: string): Promise<PlacementResponse | null> => {
    const response = await api.get(`/api/v1/learning/users/${userId}/placement`);
    return response.data;
  },

  createPlacement: async (
    userId: string,
    selfReport: Record<PlacementModality, number>,
  ): Promise<PlacementResponse> => {
    const response = await api.post(`/api/v1/learning/users/${userId}/placement`, {
      self_report: selfReport,
    });
    return response.data;
  },
};
