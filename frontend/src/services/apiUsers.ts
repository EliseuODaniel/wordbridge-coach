import api from './apiClient';
import type { JsonObject } from './apiErrors';
import type { components } from '../generated/api-schema';

type Schemas = components['schemas'];

export type User = Schemas['UserResponse'];

export type CreateUserRequest = Schemas['CreateUserRequest'];

export type UpdateUserRequest = Schemas['UpdateUserRequest'];

export type UserProfileSummary = Schemas['UserProfileSummaryResponse'];

export type LearnerDataExport = Schemas['LearnerDataExportResponse'];

export const usersApi = {
  listUsers: async (): Promise<User[]> => {
    const response = await api.get('/api/v1/users/');
    return response.data;
  },

  listProfileSummaries: async (): Promise<UserProfileSummary[]> => {
    const response = await api.get('/api/v1/users/summaries');
    return response.data;
  },

  createUser: async (userData: CreateUserRequest): Promise<User> => {
    const response = await api.post('/api/v1/users/', userData);
    return response.data;
  },

  getUser: async (userId: string): Promise<User> => {
    const response = await api.get(`/api/v1/users/${userId}`);
    return response.data;
  },

  updateUser: async (userId: string, userData: UpdateUserRequest): Promise<User> => {
    const response = await api.patch(`/api/v1/users/${userId}`, userData);
    return response.data;
  },

  exportUserData: async (userId: string): Promise<LearnerDataExport> => {
    const response = await api.get(`/api/v1/users/${userId}/export`);
    return response.data;
  },

  deleteUser: async (userId: string): Promise<{ message: string; deleted_records: JsonObject }> => {
    const response = await api.delete(`/api/v1/users/${userId}`);
    return response.data;
  },
};
