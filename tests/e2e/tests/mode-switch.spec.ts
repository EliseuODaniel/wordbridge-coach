import { test, expect } from '@playwright/test';

import { acceptCloudChatConsentIfShown, completeInitialPlacement, e2eUsername } from '../e2e-users';

test.describe('Training mode switching - E2E', () => {
  test('switches between contextual practice and Chat Coach without leaving the session shell', async ({ page }) => {
    await page.goto('/');

    const uniqueName = e2eUsername('ModeSwitchUser');
    await page.fill('[data-testid="profile-create-name"]', uniqueName);
    await page.click('[data-testid="profile-goal-100"]');
    await page.click('[data-testid="profile-create-start"]');
    await completeInitialPlacement(page, uniqueName);

    await expect(page.locator('[data-testid="study-container"]')).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'Prática contextual' })).toBeVisible();
    await expect(page.locator('[data-testid="lingvist-inline-input"]')).toBeVisible();

    await page.locator('[data-testid="mode-picker-chat"]').click();
    await acceptCloudChatConsentIfShown(page);
    await expect(page.getByRole('heading', { name: 'Chat Coach' })).toBeVisible({ timeout: 15000 });

    await page.locator('[data-testid="mode-picker-practice"]').click();
    await expect(page.locator('[data-testid="study-container"]')).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'Prática contextual' })).toBeVisible();
    await expect(page.locator('[data-testid="lingvist-inline-input"]')).toBeVisible();

    const homeButton = page.getByRole('button', { name: 'Voltar à tela inicial' });
    await expect(homeButton).toBeVisible();
    await homeButton.click();
    await expect(page.locator('[data-testid="profile-create-name"]')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Voltar à tela inicial' })).toHaveCount(0);
  });
});
