import { test, expect } from '@playwright/test';

import { completeInitialPlacement, e2eUsername } from '../e2e-users';

test.describe('Smoke', () => {
  test('loads the profile selection screen', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByText('WordBridge', { exact: true })).toBeVisible();
    await expect(page.locator('h1')).toContainText('Escolha como praticar.');
    await expect(page.locator('[data-testid="profile-create-name"]')).toBeVisible();
    await expect(page.locator('[data-testid="profile-create-start"]')).toBeVisible();
  });

  test('creates a profile and reaches the study shell', async ({ page }) => {
    await page.goto('/');

    const uniqueName = e2eUsername('SmokeUser');
    await page.fill('[data-testid="profile-create-name"]', uniqueName);
    await page.click('[data-testid="profile-create-start"]');
    await completeInitialPlacement(page, uniqueName);

    await Promise.race([
      page.waitForSelector('[data-testid="study-container"]', { timeout: 15000 }),
      page.waitForSelector('text=No cards available', { timeout: 15000 }),
    ]);

    await expect(page.locator('[data-testid="profile-create-name"]')).not.toBeVisible();
  });
});
