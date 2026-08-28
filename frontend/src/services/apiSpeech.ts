import api from './apiClient';
import { buildApiUrl } from './transportUrls';
import type { LearningContext } from './apiCards';

export interface SpeechCapabilities {
  available: boolean;
  provider: 'whisper.cpp';
  model: string;
  local_processing: true;
  stored: false;
  max_duration_seconds: number;
  max_upload_bytes: number;
  assessment_kind: 'recognition_clarity';
  phoneme_scoring: false;
  prosody_scoring: false;
  pronunciation_claim: string;
  notice: string;
}

export interface SpeechTranscription {
  transcript: string;
  language: string;
  provider: 'whisper.cpp';
  local_processing: true;
  stored: false;
  notice: string;
}

export interface SpeechWordFeedback {
  expected: string;
  status: 'matched' | 'missing' | 'different';
  heard: string | null;
}

export interface SpeechAssessment extends SpeechTranscription {
  expected_text: string;
  clarity: 'clear' | 'mostly_clear' | 'try_again';
  matched_words: number;
  expected_words: number;
  words: SpeechWordFeedback[];
  extra_words: string[];
  limitation: string;
  adaptive_action: 'advance' | 'retry_same' | 'review_later';
  focus_words: string[];
  attempt_number: number;
  learning_context: LearningContext | null;
}

const speechForm = (audio: Blob, language: string): FormData => {
  const form = new FormData();
  form.append('audio', audio, `recording.${audio.type.includes('ogg') ? 'ogg' : audio.type.includes('mp4') ? 'm4a' : 'webm'}`);
  form.append('language', language);
  return form;
};

const readError = async (response: Response): Promise<string> => {
  try {
    const body = await response.json() as { detail?: string };
    if (typeof body.detail === 'string') return body.detail;
  } catch {
    // A resposta pode não ser JSON quando o proxy local está indisponível.
  }
  return 'A transcrição local não pôde ser concluída.';
};

export const speechApi = {
  capabilities: async (signal?: AbortSignal): Promise<SpeechCapabilities> => {
    const response = await api.get('/api/v1/speech/capabilities', { signal });
    return response.data;
  },

  transcribe: async (audio: Blob, language = 'auto', signal?: AbortSignal): Promise<SpeechTranscription> => {
    const response = await fetch(buildApiUrl('/api/v1/speech/transcribe'), {
      method: 'POST',
      body: speechForm(audio, language),
      signal,
    });
    if (!response.ok) throw new Error(await readError(response));
    return response.json();
  },

  assess: async (
    audio: Blob,
    expectedText: string,
    language = 'en',
    evidence?: {
      userId: string;
      cardId: string;
      sentenceId: string;
      attemptNumber: number;
      referencePlays: number;
    },
    signal?: AbortSignal,
  ): Promise<SpeechAssessment> => {
    const form = speechForm(audio, language);
    form.append('expected_text', expectedText);
    if (evidence) {
      form.append('user_id', evidence.userId);
      form.append('card_id', evidence.cardId);
      form.append('sentence_id', evidence.sentenceId);
      form.append('attempt_number', String(evidence.attemptNumber));
      form.append('reference_plays', String(evidence.referencePlays));
    }
    const response = await fetch(buildApiUrl('/api/v1/speech/assess'), {
      method: 'POST',
      body: form,
      signal,
    });
    if (!response.ok) throw new Error(await readError(response));
    return response.json();
  },
};
