import { expect, test } from '@playwright/test';

import { completeInitialPlacement, e2eUsername } from '../e2e-users';

test('escuta exige áudio antes da resposta e revela a frase somente após o acerto', async ({ page }) => {
  await page.addInitScript(() => {
    class MockAudio extends EventTarget {
      currentTime = 0;
      playbackRate = 1;
      preload = 'auto';
      src = '';
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      load() { this.dispatchEvent(new Event('canplaythrough')); }
      pause() {}
      play() {
        setTimeout(() => {
          this.dispatchEvent(new Event('ended'));
          this.onended?.();
        }, 5);
        return Promise.resolve();
      }
    }
    Object.defineProperty(window, 'Audio', { value: MockAudio });
  });
  await page.route('**/api/v1/cards/next-practice**', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      card_id: '10000000-0000-0000-0000-000000000001',
      word_id: '10000000-0000-0000-0000-000000000002',
      sentence_id: '10000000-0000-0000-0000-000000000003',
      word: 'book',
      sentence: 'I am reading a ___.',
      gap: { start: 15, end: 18 },
      correct_answer: 'book',
      grammar_tag_pt: 'substantivo',
      word_translation_pt: 'livro',
      sentence_translation_pt: 'Estou lendo um livro.',
      is_new: true,
      learning_phase: 'learning',
      micro_progress: { current: 0, total: 10, new_words: 0 },
      audio_word_url: '/api/tts/word/test?text=book&lang=en',
      audio_sentence_url: '/api/tts/sentence/test?text=I%20am%20reading%20a%20book.&lang=en',
      content_context: {
        quality_status: 'approved', content_version: 'test', is_contemporary: true,
        validation_status: 'valid', validation_issues: [],
      },
    }),
  }));
  await page.route('**/api/v1/cards/*/answer**', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      correct: true,
      correct_answer: 'book',
      sentence_full: 'I am reading a book.',
      quality: 5,
      next_review_at: new Date().toISOString(),
    }),
  }));

  await page.goto('/?mode=listening');
  const username = e2eUsername('ListeningUser');
  await page.fill('[data-testid="profile-create-name"]', username);
  await page.click('[data-testid="profile-create-start"]');
  await completeInitialPlacement(page, username, 'Escuta');

  const input = page.getByTestId('listening-input');
  await expect(input).toBeDisabled();
  await expect(page.getByText('I am reading a book.')).toHaveCount(0);
  await page.getByTestId('listening-play').click();
  await expect(input).toBeEnabled();
  await input.fill('book');
  await page.getByRole('button', { name: 'Conferir resposta' }).click();
  await expect(page.getByText('I am reading a book.')).toBeVisible();
  await expect(page.getByText('Estou lendo um livro.')).toBeVisible();
});
