import api from './apiClient';
import type { components } from '../generated/api-schema';

type Schemas = components['schemas'];

export type PlacementModality = keyof Schemas['PlacementSelfReport'];

export type PlacementResponse = Schemas['PlacementResponse'];

export type CommunicationMission = Schemas['CommunicationMissionResponse'];

export type CommunicationMissionCatalog = Schemas['CommunicationMissionCatalogResponse'];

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
