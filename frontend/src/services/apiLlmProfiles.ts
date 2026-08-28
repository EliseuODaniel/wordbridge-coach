import api from './apiClient';

export interface LLMProfile {
  id: string;
  name: string;
  provider: string;
  model: string;
  context_window: number;
  supports_streaming: boolean;
  supports_json: boolean;
  estimated_vram: string;
  quality_tier: string;
  speed_tier: string;
  description: string;
  supported_roles: Array<'chat' | 'teacher'>;
  api_style: 'local' | 'responses' | 'chat_completions';
  privacy_note: string;
}

export interface UserLLMPreferences {
  id: string;
  user_id: string;
  chat_model_profile: string;
  teacher_model_profile: string;
  created_at: string;
  updated_at: string;
}

export interface LLMProfileCatalog {
  profiles: LLMProfile[];
  runtime_provider: string;
  requires_external_data_consent: boolean;
  consent_policy_version: string | null;
  external_data_categories: string[];
  local_only_categories: string[];
}

export interface UpdateLLMPreferencesRequest {
  chat_model_profile?: string;
  teacher_model_profile?: string;
}

export const llmProfilesApi = {
  getProfiles: async (userId?: string): Promise<LLMProfileCatalog> => {
    const params = userId ? { user_id: userId } : {};
    const response = await api.get('/api/v1/llm-profiles', { params });
    return response.data;
  },

  getMyPreferences: async (userId?: string): Promise<UserLLMPreferences> => {
    const params = userId ? { user_id: userId } : {};
    const response = await api.get('/api/v1/users/me/llm-preferences', { params });
    return response.data;
  },

  updateMyPreferences: async (
    requestData: UpdateLLMPreferencesRequest,
    userId?: string
  ): Promise<UserLLMPreferences> => {
    const params = userId ? { user_id: userId } : {};
    const response = await api.put('/api/v1/users/me/llm-preferences', requestData, { params });
    return response.data;
  },
};
