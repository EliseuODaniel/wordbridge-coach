/** API service facade for WordBridge Coach frontend */

import api from './apiClient';

export {
  getApiErrorCode,
  getApiErrorMessage,
  getApiErrorStatus,
  isRetryableApiError,
} from './apiErrors';
export type { ApiErrorDetailObject, ApiErrorResponse, JsonObject } from './apiErrors';

export { cardsApi } from './apiCards';
export type {
  AnswerRequest,
  AnswerResponse,
  Gap,
  HelpKind,
  LearningContext,
  PracticeCardResponse,
  MicroProgress,
} from './apiCards';

export { usersApi } from './apiUsers';
export type { CreateUserRequest, LearnerDataExport, UpdateUserRequest, User } from './apiUsers';

export { courseCapabilitiesApi } from './apiCourseCapabilities';
export type {
  CourseCapabilities,
  CourseGoalCapability,
  CourseLanguageCapability,
} from './apiCourseCapabilities';

export { insightsApi } from './apiInsights';
export type {
  DailyStatsResponse,
  RecentPerformanceResponse,
  ThemePerformanceResponse,
  UserDailyStatsResponse,
  WordInsightResponse,
} from './apiInsights';

export { chatApi } from './apiChat';
export type {
  AssistantDoneEvent,
  AssistantStreamTokenEvent,
  ChatConversation,
  ChatConversationList,
  ChatMessage,
  Correction,
  CreateConversationRequest,
  DraftFeedbackEvent,
  DraftIssue,
  DraftUpdateEvent,
  ErrorEvent,
  PingEvent,
  PongEvent,
  RequestAutocompleteEvent,
  TeacherAnalysisEvent,
  UserMessageEvent,
  UserMessageAcceptedEvent,
  WebSocketServerEvent,
} from './apiChat';

export { llmProfilesApi } from './apiLlmProfiles';
export type {
  LLMProfile,
  UpdateLLMPreferencesRequest,
  UserLLMPreferences,
} from './apiLlmProfiles';

export { healthApi } from './apiHealth';

export default api;
