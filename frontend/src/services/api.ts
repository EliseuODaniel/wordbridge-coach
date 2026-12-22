import type {
  ApiErrorEnvelope,
  AssistantCapabilities,
  AssistantProposal,
  AssistantThreadDetail,
  AssistantThreadSummary,
  AssistantTurnResponse,
  BackupResponse,
  ContrastiveDrillsResponse,
  Fluency432Request,
  Fluency432Response,
  FluencySprintResponse,
  FourStrandsBalance,
  GenerateIPlus1Request,
  GenerateIPlus1Response,
  HarvestErrorRequest,
  HarvestErrorResponse,
  HealthResponse,
  MissionItem,
  PlacementAnswerRequest,
  PlacementAnswerResponse,
  PlacementStartResponse,
  Profile,
  ProfileCreateInput,
  ProfileExportResponse,
  ProfileUpdateInput,
  ProgressResponse,
  ReadingAnalyzeResponse,
  ReadingListItem,
  ReadingMineRequest,
  ReadingMineResponse,
  RuntimeMetrics,
  ShadowingQueueResponse,
  SpeechAssessRequest,
  SpeechAssessResponse,
  SpeechCapabilities,
  StudyAnswerRequest,
  StudyAnswerResponse,
  StudyNextResponse,
  TodayResponse,
} from '../types/contracts';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

const buildQuery = (params: Record<string, string | number | undefined | null>): string => {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      qs.set(key, String(value));
    }
  }
  const encoded = qs.toString();
  return encoded ? `?${encoded}` : '';
};

async function requestJson<T>(url: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  const init: RequestInit = {
    method: options.method ?? 'GET',
    headers,
    signal: options.signal,
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }

  const response = await fetch(url, init);
  if (!response.ok) {
    let code = 'HTTP_ERROR';
    let message = `Falha na requisição (${response.status})`;
    let details: Record<string, unknown> | undefined;
    try {
      const parsed = (await response.json()) as Partial<ApiErrorEnvelope>;
      if (parsed?.error?.code) code = parsed.error.code;
      if (parsed?.error?.message) message = parsed.error.message;
      if (parsed?.error?.details) details = parsed.error.details;
    } catch {
      // keep fallback error message
    }
    throw new ApiError(response.status, code, message, details);
  }

  return (await response.json()) as T;
}

export const api = {
  // Health & Runtime
  getHealth(signal?: AbortSignal): Promise<HealthResponse> {
    return requestJson<HealthResponse>('/health', { signal });
  },

  getRuntimeMetrics(signal?: AbortSignal): Promise<RuntimeMetrics> {
    return requestJson<RuntimeMetrics>('/api/v1/runtime/metrics', { signal });
  },

  // Today & Progress
  getToday(profileId?: string, signal?: AbortSignal): Promise<TodayResponse> {
    return requestJson<TodayResponse>(
      `/api/v1/today${buildQuery({ profile_id: profileId })}`,
      { signal },
    );
  },

  getProgress(profileId?: string, days = 30, signal?: AbortSignal): Promise<ProgressResponse> {
    return requestJson<ProgressResponse>(
      `/api/v1/progress${buildQuery({ profile_id: profileId, days })}`,
      { signal },
    );
  },

  // Profiles, Export & Backup
  async listProfiles(signal?: AbortSignal): Promise<Profile[]> {
    const res = await requestJson<{ profiles: Profile[] }>('/api/v1/profiles', { signal });
    return res.profiles;
  },

  createProfile(input: ProfileCreateInput, signal?: AbortSignal): Promise<Profile> {
    return requestJson<Profile>('/api/v1/profiles', {
      method: 'POST',
      body: input,
      signal,
    });
  },

  updateProfile(id: string, input: ProfileUpdateInput, signal?: AbortSignal): Promise<Profile> {
    return requestJson<Profile>(`/api/v1/profiles/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: input,
      signal,
    });
  },

  deleteProfile(id: string, signal?: AbortSignal): Promise<{ deleted: boolean; id: string }> {
    return requestJson<{ deleted: boolean; id: string }>(
      `/api/v1/profiles/${encodeURIComponent(id)}`,
      { method: 'DELETE', signal },
    );
  },

  exportProfile(id: string, signal?: AbortSignal): Promise<ProfileExportResponse> {
    return requestJson<ProfileExportResponse>(
      `/api/v1/profiles/${encodeURIComponent(id)}/export`,
      { signal },
    );
  },

  backupProfile(id: string, signal?: AbortSignal): Promise<BackupResponse> {
    return requestJson<BackupResponse>(
      `/api/v1/profiles/${encodeURIComponent(id)}/backup`,
      { method: 'POST', signal },
    );
  },

  // Study Loop (FSRS-6)
  getStudyNext(
    params: {
      profileId?: string;
      mode?: 'all' | 'review' | 'new' | 'mission' | 'chunk_assembly' | 'fluency';
      missionId?: string;
      limit?: number;
    } = {},
    signal?: AbortSignal,
  ): Promise<StudyNextResponse> {
    return requestJson<StudyNextResponse>(
      `/api/v1/study/next${buildQuery({
        profile_id: params.profileId,
        mode: params.mode ?? 'all',
        mission_id: params.missionId,
        limit: params.limit ?? 1,
      })}`,
      { signal },
    );
  },

  submitStudyAnswer(
    input: StudyAnswerRequest,
    signal?: AbortSignal,
  ): Promise<StudyAnswerResponse> {
    return requestJson<StudyAnswerResponse>('/api/v1/study/answer', {
      method: 'POST',
      body: input,
      signal,
    });
  },

  // Placement (IRT Adaptive Diagnostic)
  startPlacement(profileId: string, signal?: AbortSignal): Promise<PlacementStartResponse> {
    return requestJson<PlacementStartResponse>('/api/v1/placement/start', {
      method: 'POST',
      body: { profile_id: profileId },
      signal,
    });
  },

  answerPlacement(
    input: PlacementAnswerRequest,
    signal?: AbortSignal,
  ): Promise<PlacementAnswerResponse> {
    return requestJson<PlacementAnswerResponse>('/api/v1/placement/answer', {
      method: 'POST',
      body: input,
      signal,
    });
  },

  // Nation's Four Strands Balance
  getStrandsBalance(
    profileId: string,
    days = 7,
    signal?: AbortSignal,
  ): Promise<FourStrandsBalance> {
    return requestJson<FourStrandsBalance>(
      `/api/v1/strands/balance${buildQuery({ profile_id: profileId, days })}`,
      { signal },
    );
  },

  // Contrastive PT-BR -> EN Drills, Fluency Sprint & Error Harvesting
  getContrastiveDrills(
    profileId: string,
    limit = 12,
    signal?: AbortSignal,
  ): Promise<ContrastiveDrillsResponse> {
    return requestJson<ContrastiveDrillsResponse>(
      `/api/v1/study/contrastive-drills${buildQuery({ profile_id: profileId, limit })}`,
      { signal },
    );
  },

  getFluencySprint(
    profileId: string,
    limit = 20,
    signal?: AbortSignal,
  ): Promise<FluencySprintResponse> {
    return requestJson<FluencySprintResponse>(
      `/api/v1/study/fluency-sprint${buildQuery({ profile_id: profileId, limit })}`,
      { signal },
    );
  },

  harvestErrorCard(
    input: HarvestErrorRequest,
    signal?: AbortSignal,
  ): Promise<HarvestErrorResponse> {
    return requestJson<HarvestErrorResponse>('/api/v1/study/harvest-error', {
      method: 'POST',
      body: input,
      signal,
    });
  },

  // Readings (i+1 & Sentence Mining)
  async listReadings(
    params: { profileId?: string; cefr?: string; domain?: string } = {},
    signal?: AbortSignal,
  ): Promise<ReadingListItem[]> {
    const res = await requestJson<{ readings: ReadingListItem[] }>(
      `/api/v1/readings${buildQuery({
        profile_id: params.profileId,
        cefr: params.cefr,
        domain: params.domain,
      })}`,
      { signal },
    );
    return res.readings;
  },

  createReading(
    input: {
      profile_id: string;
      title: string;
      cefr_level: string;
      domain: string;
      body: string;
      glossary?: Record<string, string>;
    },
    signal?: AbortSignal,
  ): Promise<{ reading: ReadingListItem }> {
    return requestJson<{ reading: ReadingListItem }>('/api/v1/readings', {
      method: 'POST',
      body: input,
      signal,
    });
  },

  analyzeReading(
    readingId: string,
    profileId?: string,
    signal?: AbortSignal,
  ): Promise<ReadingAnalyzeResponse> {
    return requestJson<ReadingAnalyzeResponse>(
      `/api/v1/readings/${encodeURIComponent(readingId)}/analyze${buildQuery({
        profile_id: profileId,
      })}`,
      { signal },
    );
  },

  mineReadingSentence(
    readingId: string,
    input: ReadingMineRequest,
    signal?: AbortSignal,
  ): Promise<ReadingMineResponse> {
    return requestJson<ReadingMineResponse>(
      `/api/v1/readings/${encodeURIComponent(readingId)}/mine`,
      {
        method: 'POST',
        body: input,
        signal,
      },
    );
  },

  generateIPlus1Story(
    input: GenerateIPlus1Request,
    signal?: AbortSignal,
  ): Promise<GenerateIPlus1Response> {
    return requestJson<GenerateIPlus1Response>('/api/v1/readings/generate-i-plus-1', {
      method: 'POST',
      body: input,
      signal,
    });
  },

  // Speech (TTS & ASR)
  getSpeechCapabilities(signal?: AbortSignal): Promise<SpeechCapabilities> {
    return requestJson<SpeechCapabilities>('/api/v1/speech/capabilities', { signal });
  },

  async fetchTtsAudio(
    text: string,
    options: { voice?: string; rate?: number; signal?: AbortSignal } = {},
  ): Promise<Blob> {
    const url = `/api/v1/speech/tts${buildQuery({
      text,
      voice: options.voice,
      rate: options.rate ?? 1.0,
    })}`;
    const response = await fetch(url, { signal: options.signal });
    if (!response.ok) {
      let code = 'TTS_UNAVAILABLE';
      let message = 'Serviço de voz indisponível';
      try {
        const parsed = (await response.json()) as Partial<ApiErrorEnvelope>;
        if (parsed?.error?.code) code = parsed.error.code;
        if (parsed?.error?.message) message = parsed.error.message;
      } catch {
        // ignore JSON parse failure on binary error
      }
      throw new ApiError(response.status, code, message);
    }
    return response.blob();
  },

  assessSpeech(
    input: SpeechAssessRequest,
    signal?: AbortSignal,
  ): Promise<SpeechAssessResponse> {
    return requestJson<SpeechAssessResponse>('/api/v1/speech/assess', {
      method: 'POST',
      body: input,
      signal,
    });
  },

  getShadowingQueue(
    profileId: string,
    limit = 8,
    signal?: AbortSignal,
  ): Promise<ShadowingQueueResponse> {
    return requestJson<ShadowingQueueResponse>(
      `/api/v1/speech/shadowing-queue${buildQuery({ profile_id: profileId, limit })}`,
      { signal },
    );
  },

  recordFluency432(
    input: Fluency432Request,
    signal?: AbortSignal,
  ): Promise<Fluency432Response> {
    return requestJson<Fluency432Response>('/api/v1/speech/fluency-432', {
      method: 'POST',
      body: input,
      signal,
    });
  },

  // Missions
  async listMissions(profileId?: string, signal?: AbortSignal): Promise<MissionItem[]> {
    const res = await requestJson<{ missions: MissionItem[] }>(
      `/api/v1/missions${buildQuery({ profile_id: profileId })}`,
      { signal },
    );
    return res.missions;
  },

  // AI Coach Assistant & Proposals
  getAssistantCapabilities(signal?: AbortSignal): Promise<AssistantCapabilities> {
    return requestJson<AssistantCapabilities>('/api/v1/assistant/capabilities', { signal });
  },

  async listAssistantThreads(
    profileId?: string,
    signal?: AbortSignal,
  ): Promise<AssistantThreadSummary[]> {
    const res = await requestJson<{ threads: AssistantThreadSummary[] }>(
      `/api/v1/assistant/threads${buildQuery({ profile_id: profileId })}`,
      { signal },
    );
    return res.threads;
  },

  async createAssistantThread(
    input: { profile_id: string; title: string; context?: Record<string, unknown> },
    signal?: AbortSignal,
  ): Promise<AssistantThreadSummary> {
    const res = await requestJson<{ thread: AssistantThreadSummary }>('/api/v1/assistant/threads', {
      method: 'POST',
      body: input,
      signal,
    });
    return res.thread;
  },

  getAssistantThread(threadId: string, signal?: AbortSignal): Promise<AssistantThreadDetail> {
    return requestJson<AssistantThreadDetail>(
      `/api/v1/assistant/threads/${encodeURIComponent(threadId)}`,
      { signal },
    );
  },

  deleteAssistantThread(
    threadId: string,
    signal?: AbortSignal,
  ): Promise<{ deleted: boolean; id: string }> {
    return requestJson<{ deleted: boolean; id: string }>(
      `/api/v1/assistant/threads/${encodeURIComponent(threadId)}`,
      { method: 'DELETE', signal },
    );
  },

  sendAssistantTurn(
    threadId: string,
    input: { content: string; mode?: string; provider?: 'agy' | 'codex' | 'api' | 'mock' },
    signal?: AbortSignal,
  ): Promise<AssistantTurnResponse> {
    return requestJson<AssistantTurnResponse>(
      `/api/v1/assistant/threads/${encodeURIComponent(threadId)}/turn`,
      {
        method: 'POST',
        body: input,
        signal,
      },
    );
  },

  approveProposal(
    proposalId: string,
    signal?: AbortSignal,
  ): Promise<{
    proposal_id: string;
    status: 'approved';
    applied_result: Record<string, unknown>;
    resolved_at: string;
  }> {
    return requestJson(
      `/api/v1/assistant/proposals/${encodeURIComponent(proposalId)}/approve`,
      { method: 'POST', signal },
    );
  },

  rejectProposal(
    proposalId: string,
    reason?: string,
    signal?: AbortSignal,
  ): Promise<{
    proposal_id: string;
    status: 'rejected';
    resolved_at: string;
  }> {
    return requestJson(
      `/api/v1/assistant/proposals/${encodeURIComponent(proposalId)}/reject`,
      {
        method: 'POST',
        body: reason ? { reason } : {},
        signal,
      },
    );
  },
};

export type ProposalResolution = Pick<AssistantProposal, 'id' | 'status'>;
