import { test, expect } from '@playwright/test';

import { completeInitialPlacement, e2eUsername } from '../e2e-users';

test.describe('Chat Coach - E2E', () => {
  test('starts a new profile directly in Chat Coach mode', async ({ page }) => {
    await page.goto('/?mode=chat');

    const uniqueName = e2eUsername('ChatCoachUser');
    await page.fill('[data-testid="profile-create-name"]', uniqueName);
    await page.click('[data-testid="profile-create-start"]');
    await completeInitialPlacement(page, uniqueName, 'Conversa');

    await expect(page.getByRole('heading', { name: 'Chat Coach' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByPlaceholder('Escreva sua mensagem…')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Enviar' })).toBeDisabled();
    await expect(page.getByRole('heading', { name: 'Feedback' })).toBeVisible();
    await expect(page.getByRole('complementary').getByText('Coach memory')).toBeVisible();

    await page.getByRole('button', { name: 'Escolher missão comunicativa' }).click();
    await expect(page.getByRole('heading', { name: 'Escolha uma missão comunicativa' })).toBeVisible();
    await expect(page.getByText('Repassar uma mensagem')).toBeVisible();
    await expect(page.getByRole('button', { name: /Mediação · A2 Repassar uma mensagem/ })).toBeVisible();
    await page.getByRole('button', { name: 'Fechar' }).click();

    if ((page.viewportSize()?.width ?? 0) >= 1024) {
      const conversation = page.getByTestId('chat-coach-conversation');
      const feedback = page.getByTestId('chat-coach-feedback');
      const layout = page.getByTestId('chat-coach-layout');
      const composer = page.getByTestId('chat-coach-composer');
      const conversationBox = await conversation.boundingBox();
      const feedbackBox = await feedback.boundingBox();
      const layoutBox = await layout.boundingBox();
      const composerBox = await composer.boundingBox();

      expect(layoutBox?.width).toBeGreaterThan((page.viewportSize()?.width ?? 0) - 40);
      expect(conversationBox?.width).toBeGreaterThan(feedbackBox?.width ?? 0);
      expect(composerBox?.width).toBeLessThanOrEqual(800);
      expect(feedbackBox?.width).toBeGreaterThanOrEqual(340);
      expect(await feedback.evaluate((element) => element.scrollHeight <= element.clientHeight + 1)).toBe(true);
      expect(await feedback.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);

      await feedback.locator('summary').filter({ hasText: 'Coach memory' }).click();
      await expect(feedback.getByText('Feedback: Portuguese')).toBeVisible();
    }
  });

  test('opens Chat Coach from an existing profile card', async ({ page }) => {
    const uniqueName = e2eUsername('ChatCardUser');
    const response = await page.request.post('/api/v1/users/', {
      data: {
        username: uniqueName,
        language_preference: 'pt',
        target_language: 'en',
        word_goal_rank: 100,
      },
    });
    expect(response.ok()).toBeTruthy();

    await page.goto('/');

    const profileCard = page.locator('[data-testid="profile-card"]').filter({ hasText: uniqueName });
    await expect(profileCard).toBeVisible();
    await profileCard.getByRole('button', { name: `Abrir Conversa para ${uniqueName}` }).click();
    await completeInitialPlacement(page, uniqueName, 'Conversa');

    await expect(page.getByRole('heading', { name: 'Chat Coach' })).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: 'Abrir configurações do modelo' }).click();

    const settingsDialog = page.getByRole('dialog', { name: 'Configurações de modelo' });
    await expect(settingsDialog).toBeVisible();
    const catalogResponse = await page.request.get('/api/v1/llm-profiles');
    expect(catalogResponse.ok()).toBeTruthy();
    const catalog = await catalogResponse.json() as {
      profiles: Array<{ id: string; name: string; supported_roles: string[] }>;
    };
    const chatModel = settingsDialog.locator('#llm-chat-model');
    const teacherModel = settingsDialog.locator('#llm-teacher-model');
    const chatProfiles = catalog.profiles.filter((profile) => profile.supported_roles.includes('chat'));
    const teacherProfiles = catalog.profiles.filter((profile) => profile.supported_roles.includes('teacher'));

    if (catalog.profiles.length === 0) {
      await expect(settingsDialog.getByText('Nenhum modelo disponível no momento.')).toBeVisible();
      await expect(settingsDialog.getByRole('button', { name: 'Salvar preferências' })).toBeDisabled();
    } else {
      await expect(chatModel.locator('option')).toHaveText(chatProfiles.map((profile) => profile.name));
      await expect(teacherModel.locator('option')).toHaveText(teacherProfiles.map((profile) => profile.name));

      await chatModel.selectOption(chatProfiles.at(-1)!.id);
      await settingsDialog.getByRole('button', { name: 'Salvar preferências' }).click();
      await expect(settingsDialog.getByText('Preferências salvas e aplicadas à conexão atual.')).toBeVisible();
    }
  });

  test('confirma o envio uma vez e mantém apenas o modal superior ativo', async ({ page }) => {
    test.setTimeout(180000);
    await page.goto('/?mode=chat');
    const uniqueName = e2eUsername('ChatLifecycle');
    await page.fill('[data-testid="profile-create-name"]', uniqueName);
    await page.click('[data-testid="profile-create-start"]');
    await completeInitialPlacement(page, uniqueName, 'Conversa');

    const composer = page.getByPlaceholder('Escreva sua mensagem…');
    const sendButton = page.getByRole('button', { name: 'Enviar' });
    await expect(composer).toBeVisible({ timeout: 15000 });

    const message = 'I practice English every day.';
    await composer.fill(message);
    await expect(sendButton).toBeEnabled({ timeout: 10000 });
    await sendButton.click();
    await expect(sendButton).toBeDisabled();
    const conversation = page.getByTestId('chat-coach-conversation');
    await expect(conversation.getByTestId('chat-message-user').locator('p').first()).toHaveText(message, { timeout: 15000 });
    await expect(conversation.getByTestId('chat-message-assistant')).toHaveCount(1, { timeout: 120000 });
    await expect(conversation.getByTestId('chat-message-assistant')).not.toBeEmpty();
    await expect(page.getByTestId('chat-coach-feedback').getByTestId('teacher-analysis')).toBeVisible({ timeout: 120000 });

    await composer.fill('A second draft.');
    await expect(sendButton).toBeEnabled({ timeout: 15000 });
    await composer.fill('');
    await page.getByRole('button', { name: 'Abrir histórico de conversas' }).click();
    await expect(page.getByRole('dialog', { name: 'Histórico de conversas' })).toBeVisible();

    await page.getByRole('button', { name: /Excluir conversa/ }).first().click();
    await expect(page.getByRole('alertdialog', { name: 'Excluir esta conversa?' })).toBeVisible();
    await page.keyboard.press('Escape');

    await expect(page.getByRole('alertdialog', { name: 'Excluir esta conversa?' })).not.toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Histórico de conversas' })).toBeVisible();
  });
});
