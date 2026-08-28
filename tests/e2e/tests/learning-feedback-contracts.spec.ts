import { expect, test, type APIResponse, type Page } from '@playwright/test';

import { completeInitialPlacement, e2eUsername } from '../e2e-users';

type PracticeCard = {
  card_id: string;
  correct_answer: string;
};

async function createProfileAndOpenMode(
  page: Page,
  label: string,
  mode: 'Prática' | 'Conversa',
): Promise<{ username: string; userId: string }> {
  const username = e2eUsername(label);
  await page.goto(mode === 'Conversa' ? '/?mode=chat' : '/');
  await page.getByTestId('profile-create-name').fill(username);
  await page.getByTestId('profile-create-start').click();
  await completeInitialPlacement(page, username, mode);

  const usersResponse = await page.request.get('/api/v1/users/');
  expect(usersResponse.ok()).toBeTruthy();
  const users = await usersResponse.json() as Array<{ id: string; username: string }>;
  const user = users.find((candidate) => candidate.username === username);
  expect(user, `Perfil E2E ${username} deveria existir`).toBeTruthy();

  return { username, userId: user!.id };
}

test.describe('Contratos críticos de aprendizagem', () => {
  test('Prática atualiza os quatro insights após cada tentativa e expõe a palavra real', async ({ page }) => {
    let currentCard: PracticeCard | null = null;
    const insightRequests = {
      frequency: 0,
      recent: 0,
      themes: 0,
      daily: 0,
    };

    page.on('response', async (response: APIResponse) => {
      const url = response.url();
      if (response.ok() && url.includes('/api/v1/cards/next-practice')) {
        currentCard = await response.json() as PracticeCard;
      }
      if (!url.includes('/api/v1/insights/')) return;
      if (url.includes('/word/') || url.includes('/word-by-card/')) insightRequests.frequency += 1;
      else if (url.includes('/recent')) insightRequests.recent += 1;
      else if (url.includes('/themes')) insightRequests.themes += 1;
      else if (url.includes('/daily')) insightRequests.daily += 1;
    });

    const { userId } = await createProfileAndOpenMode(page, 'InsightsContract', 'Prática');
    await expect(page.getByTestId('lingvist-inline-input')).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => currentCard).not.toBeNull();

    await page.getByRole('button', { name: 'Explorar' }).click();
    await expect(page.getByTestId('frequency-chart')).toBeVisible();
    await expect(page.getByTestId('recent-performance')).toBeVisible();
    await expect(page.getByTestId('theme-performance')).toBeVisible();
    await expect(page.getByTestId('progress-chart')).toBeVisible();
    await expect.poll(() => Object.values(insightRequests).every((count) => count >= 1)).toBe(true);

    const countsBeforeAttempt = { ...insightRequests };
    const wrongAnswer = currentCard!.correct_answer === '__resposta_incorreta__'
      ? '__outra_resposta_incorreta__'
      : '__resposta_incorreta__';
    await page.getByTestId('lingvist-inline-input').fill(wrongAnswer);
    await page.getByTestId('lingvist-inline-input').press('Enter');
    await expect(page.getByText('Tente novamente', { exact: true })).toBeVisible();

    await expect.poll(() => insightRequests.frequency).toBeGreaterThan(countsBeforeAttempt.frequency);
    await expect.poll(() => insightRequests.recent).toBeGreaterThan(countsBeforeAttempt.recent);
    await expect.poll(() => insightRequests.themes).toBeGreaterThan(countsBeforeAttempt.themes);
    await expect.poll(() => insightRequests.daily).toBeGreaterThan(countsBeforeAttempt.daily);
    await expect(page.getByTestId('recent-performance')).toContainText('últimos 1 cards');

    const recentResponse = await page.request.get(`/api/v1/insights/user/${userId}/recent?responses=1`);
    expect(recentResponse.ok()).toBeTruthy();
    const recent = await recentResponse.json() as {
      recent_responses: Array<{ card_id: string; word: string }>;
      metrics: { session_cards: number };
    };
    expect(recent.metrics.session_cards).toBe(1);
    expect(recent.recent_responses[0].card_id).toBe(currentCard!.card_id);
    expect(recent.recent_responses[0].word).not.toBe('word_placeholder');
    expect(recent.recent_responses[0].word.trim().length).toBeGreaterThan(0);
  });

  test('Chat mantém o feedback da última digitação e entrega análise após o turno', async ({ page }) => {
    test.setTimeout(180_000);
    await createProfileAndOpenMode(page, 'ChatFeedbackContract', 'Conversa');

    const composer = page.getByPlaceholder('Escreva sua mensagem…');
    const feedback = page.getByTestId('chat-coach-feedback');
    await expect(composer).toBeVisible({ timeout: 15_000 });

    for (const draft of [
      'i',
      'i go',
      'i go to school',
      'i go to school yesterday.',
    ]) {
      await composer.fill(draft);
    }

    await expect(feedback.getByText('Seu texto')).toBeVisible({ timeout: 15_000 });
    await expect(feedback).toContainText('i go to school yesterday.');
    await expect(feedback).toContainText('2 ajustes');
    await expect(feedback).toContainText('Versão sugerida');
    await expect(feedback).toContainText('I went to school yesterday.');

    await page.getByRole('button', { name: 'Enviar' }).click();
    const conversation = page.getByTestId('chat-coach-conversation');
    await expect(conversation.getByTestId('chat-message-user')).toHaveCount(1, { timeout: 15_000 });
    await expect(conversation.getByTestId('chat-message-assistant')).toHaveCount(1, { timeout: 120_000 });
    await expect(conversation.getByTestId('chat-message-assistant')).not.toBeEmpty();
    await expect(feedback.getByTestId('teacher-analysis')).toBeVisible({ timeout: 120_000 });
    await expect(feedback).toContainText('Análise do professor');

    await composer.fill('I work from home every day.');
    await expect(feedback).toContainText('I work from home every day.', { timeout: 15_000 });
    await expect(feedback).toContainText('Em dia');
    await expect(feedback).not.toContainText('2 ajustes');

    // Send before the 600 ms draft debounce. The backend must still evaluate
    // the exact submitted text instead of preserving the previous clean state.
    await composer.fill('i go home yesterday.');
    await page.getByRole('button', { name: 'Enviar' }).click();
    await expect(conversation.getByTestId('chat-message-user')).toHaveCount(2, { timeout: 15_000 });
    await expect(feedback).toContainText('i go home yesterday.', { timeout: 15_000 });
    await expect(feedback).toContainText('I went home yesterday.');
    await expect(feedback).toContainText('2 ajustes');
    await expect(conversation.getByTestId('chat-message-assistant')).toHaveCount(2, { timeout: 120_000 });
    await expect(feedback.getByTestId('teacher-analysis')).toBeVisible({ timeout: 120_000 });
  });
});
