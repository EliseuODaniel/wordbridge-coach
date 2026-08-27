import { expect, test } from '@playwright/test';

const card = {
  card_id: 'speech-card-1',
  word_id: 'speech-word-1',
  sentence_id: 'speech-sentence-1',
  word: 'bus',
  sentence: 'I take the ___ to work every morning.',
  gap: { start: 11, end: 14 },
  correct_answer: 'bus',
  grammar_tag_pt: 'substantivo, singular',
  word_translation_pt: 'ônibus',
  sentence_translation_pt: 'Eu pego o ônibus para o trabalho todas as manhãs.',
  sentence_source: null,
  is_new: true,
  learning_phase: 'learning',
  micro_progress: { current: 1, total: 10, new_words: 1 },
  audio_word_url: '/api/tts/word/bus?text=bus&lang=en',
  audio_sentence_url: '/api/tts/sentence/bus?text=I%20take%20the%20bus%20to%20work%20every%20morning.&lang=en',
  learning_context: null,
  competency: null,
  content_context: {
    cefr_level: 'A2',
    quality_status: 'approved',
    content_version: 'e2e',
    is_contemporary: true,
    validation_status: 'valid',
    validation_issues: [],
  },
};

test.describe('Laboratório de fala', () => {
  test('grava, mantém replay local e mostra comparação honesta do ASR', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined }] }),
        },
      });

      class MockMediaRecorder {
        static isTypeSupported = () => true;
        state = 'inactive';
        mimeType = 'audio/webm;codecs=opus';
        ondataavailable: ((event: { data: Blob }) => void) | null = null;
        onstop: (() => void) | null = null;
        onerror: (() => void) | null = null;
        start() { this.state = 'recording'; }
        stop() {
          this.state = 'inactive';
          this.ondataavailable?.({ data: new Blob(['local-audio'], { type: this.mimeType }) });
          this.onstop?.();
        }
      }
      Object.defineProperty(window, 'MediaRecorder', { configurable: true, value: MockMediaRecorder });
    });

    await page.route('**/api/v1/cards/next-practice**', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(card),
    }));
    await page.route('**/api/v1/speech/capabilities', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        available: true,
        provider: 'whisper.cpp',
        model: 'base-multilingual',
        local_processing: true,
        stored: false,
        max_duration_seconds: 30,
        max_upload_bytes: 8388608,
        assessment_kind: 'recognition_clarity',
        notice: 'Processado localmente.',
      }),
    }));
    await page.route('**/api/v1/speech/assess', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        transcript: 'I take the bus to work every morning.',
        language: 'en',
        provider: 'whisper.cpp',
        local_processing: true,
        stored: false,
        notice: 'Processado localmente.',
        expected_text: 'I take the bus to work every morning.',
        clarity: 'clear',
        matched_words: 8,
        expected_words: 8,
        words: ['I', 'take', 'the', 'bus', 'to', 'work', 'every', 'morning'].map((expected) => ({ expected, status: 'matched', heard: null })),
        extra_words: [],
        limitation: 'Mostra o que o reconhecedor entendeu; não mede sotaque.',
      }),
    }));

    await page.goto('/?mode=speaking');
    const uniqueName = `SpeakingUser${Date.now()}`;
    await page.fill('[data-testid="profile-create-name"]', uniqueName);
    await page.click('[data-testid="profile-create-start"]');

    await expect(page.getByRole('heading', { name: 'Laboratório de fala' })).toBeVisible();
    await expect(page.getByText('I take the bus to work every morning.')).toBeVisible();
    await page.getByTestId('speaking-record').click();
    await page.getByTestId('speaking-record').click();
    await expect(page.getByTestId('speaking-recording-ready')).toBeVisible();
    await page.getByTestId('speaking-assess').click();
    await expect(page.getByTestId('speaking-assessment')).toContainText('O reconhecedor entendeu a frase inteira');
    await expect(page.getByTestId('speaking-assessment')).toContainText('não mede sotaque');
  });

  test('dita uma mensagem no Chat Coach e exige revisão antes do envio', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined }] }),
        },
      });
      class MockMediaRecorder {
        static isTypeSupported = () => true;
        state = 'inactive';
        mimeType = 'audio/webm;codecs=opus';
        ondataavailable: ((event: { data: Blob }) => void) | null = null;
        onstop: (() => void) | null = null;
        onerror: (() => void) | null = null;
        start() { this.state = 'recording'; }
        stop() {
          this.state = 'inactive';
          this.ondataavailable?.({ data: new Blob(['voice-draft'], { type: this.mimeType }) });
          this.onstop?.();
        }
      }
      Object.defineProperty(window, 'MediaRecorder', { configurable: true, value: MockMediaRecorder });
    });
    await page.route('**/api/v1/speech/capabilities', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        available: true,
        provider: 'whisper.cpp',
        model: 'base-multilingual',
        local_processing: true,
        stored: false,
        max_duration_seconds: 30,
        max_upload_bytes: 8388608,
        assessment_kind: 'recognition_clarity',
        notice: 'Processado localmente.',
      }),
    }));
    await page.route('**/api/v1/speech/transcribe', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        transcript: 'I would like a coffee, please.',
        language: 'en',
        provider: 'whisper.cpp',
        local_processing: true,
        stored: false,
        notice: 'Processado localmente.',
      }),
    }));

    await page.goto('/?mode=chat');
    await page.fill('[data-testid="profile-create-name"]', `VoiceChatUser${Date.now()}`);
    await page.click('[data-testid="profile-create-start"]');

    const composer = page.getByPlaceholder('Escreva sua mensagem…');
    await expect(composer).toBeVisible();
    const microphone = page.getByTestId('chat-voice-dictation');
    await microphone.click();
    await microphone.click();

    await expect(composer).toHaveValue('I would like a coffee, please.');
    await expect(page.getByText('Transcrição adicionada ao rascunho')).toBeVisible();
    await expect(page.getByTestId('chat-message-user')).toHaveCount(0);
  });
});
