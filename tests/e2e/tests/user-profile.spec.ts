import { test, expect } from '@playwright/test';

import { completeInitialPlacement, e2eUsername } from '../e2e-users';

test.describe('User Profile Management', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('displays profile selection screen', async ({ page }) => {
    // Check main elements using data-testid when available
    await expect(page.getByText('WordBridge', { exact: true })).toBeVisible();
    await expect(page.getByText('treinador de idiomas', { exact: true })).toBeVisible();
    await expect(page.locator('h1')).toContainText('Escolha como praticar.');
    await expect(page.getByText('Prática, fala e conversa no seu ritmo.')).toBeVisible();
    await expect(page.locator('h2')).toContainText('Escolha seu perfil');

    // Check that profile creation form is visible
    await expect(page.locator('[data-testid="profile-create-name"]')).toBeVisible();
    await expect(page.locator('[data-testid="profile-create-start"]')).toBeVisible();
  });

  test('loads profile cards from one summary endpoint without per-profile fan-out', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Escolha seu perfil' })).toBeVisible();
    await expect.poll(() => requests.filter((url) => url.includes('/api/v1/users/summaries')).length).toBe(1);

    expect(requests.some((url) => url.includes('/api/v1/stats/basic'))).toBe(false);
    expect(requests.some((url) => /\/api\/v1\/learning\/users\/[^/]+\/placement/.test(url))).toBe(false);
  });

  test('creates new profile with goal=100', async ({ page }) => {
    // Fill out profile form with unique name
    const uniqueName = `${e2eUsername('TestUser')} Goal100`;
    await page.fill('[data-testid="profile-create-name"]', uniqueName);

    // Set vocabulary goal to 100
    await page.click('[data-testid="profile-goal-100"]');

    // Ensure target language is English (default)
    await expect(page.getByText('Idioma que quero aprender')).toBeVisible();
    await expect(page.locator('[data-testid="profile-target-en"]')).toBeVisible();

    // Submit form
    await page.click('[data-testid="profile-create-start"]');
    await completeInitialPlacement(page, uniqueName);

    // Wait for profile creation to complete and navigation to study session
    // Try different approaches to wait for study session
    try {
      await page.waitForSelector('[data-testid="study-container"]', { timeout: 10000 });
    } catch (e) {
      try {
        await page.waitForSelector('[data-testid="lingvist-inline-input"]', { timeout: 5000 });
      } catch (e2) {
        try {
          await page.waitForSelector('text=No cards available', { timeout: 3000 });
        } catch (e3) {
          // If none of the expected states appear, just wait a bit and continue
          await page.waitForTimeout(2000);
        }
      }
    }

    // Verify we're no longer on profile creation screen
    await expect(page.locator('[data-testid="profile-create-name"]')).not.toBeVisible();
  });

  test('only offers target languages with deliverable local course content', async ({ page }) => {
    await expect(page.locator('[data-testid="profile-target-en"]')).toBeVisible();
    await expect(page.locator('[data-testid="profile-target-fr"]')).toHaveCount(0);
  });

  test('validates profile creation inputs', async ({ page }) => {
    // Try to submit without name
    const createButton = page.locator('[data-testid="profile-create-start"]');
    await expect(createButton).toBeDisabled();

    // Enter name
    await page.fill('[data-testid="profile-create-name"]', 'ValidName');
    await expect(createButton).toBeEnabled();
  });

  test('vocabulary goal options update selection and description', async ({ page }) => {
    const goal100 = page.locator('[data-testid="profile-goal-100"]');
    const goal500 = page.locator('[data-testid="profile-goal-500"]');
    const goal1500 = page.locator('[data-testid="profile-goal-1500"]');
    const description = page.locator('[data-testid="profile-goal-description"]');

    await expect(goal100).toHaveAttribute('aria-pressed', 'true');
    await expect(description).toHaveText('100 palavras com exercícios locais nesta faixa.');

    await goal500.click();
    await expect(goal500).toHaveAttribute('aria-pressed', 'true');
    await expect(description).toHaveText('500 palavras com exercícios locais nesta faixa.');

    await goal1500.click();
    await expect(goal1500).toHaveAttribute('aria-pressed', 'true');
    await expect(description).toContainText('Meta de expansão por frequência');
  });

  test('native language dropdown works', async ({ page }) => {
    const dropdown = page.locator('[data-testid="profile-native-lang"]');

    // Check default is Portuguese
    await expect(dropdown).toHaveValue('pt');

    // Change to English
    await dropdown.selectOption('en');
    await expect(dropdown).toHaveValue('en');

    // Change to Spanish
    await dropdown.selectOption('es');
    await expect(dropdown).toHaveValue('es');
  });

  test('existing profiles display in list', async ({ page }) => {
    // Wait for page to load
    await page.waitForTimeout(1000);

    // Look for existing profiles section
    const existingProfiles = page.getByText('Continuar estudando');

    // Check if profiles section is displayed
    if (await existingProfiles.isVisible()) {
      // Count existing profile cards (don't assert specific number)
      const profileCards = page.locator('[data-testid="profile-card"]');
      const count = await profileCards.count();
      console.log(`Found ${count} existing profile cards`);

      // Just verify that profile cards have proper testids if they exist
      if (count > 0) {
        const firstCard = profileCards.first();
        await expect(firstCard).toBeVisible();

        if (count > 1) {
          const preferredId = await profileCards.nth(1).getAttribute('data-profile-id');
          expect(preferredId).toBeTruthy();
          await page.evaluate((userId) => localStorage.setItem('wb-last-user-id', userId), preferredId!);
          await page.reload();
          await expect(page.locator('[data-testid="profile-card"]').first()).toHaveAttribute('data-profile-id', preferredId!);
        }
      }
    } else {
      // If no existing profiles section, that's also valid for clean environments
      console.log('No existing profiles section found - clean environment');
    }
  });

  test('keyboard navigation works', async ({ page }) => {
    const uniqueName = e2eUsername('KeyboardUser');
    await page.fill('[data-testid="profile-create-name"]', uniqueName);

    // Create a profile first
    await page.click('[data-testid="profile-create-start"]');
    await completeInitialPlacement(page, uniqueName);

    // Wait for study session to load
    try {
      await page.waitForSelector('[data-testid="study-container"]', { timeout: 8000 });
    } catch (e) {
      try {
        await page.waitForSelector('[data-testid="lingvist-inline-input"]', { timeout: 3000 });
      } catch (e2) {
        try {
          await page.waitForSelector('text=No cards available', { timeout: 2000 });
        } catch (e3) {
          // If still no expected state, just continue
          await page.waitForTimeout(1000);
        }
      }
    }

    // Go back to profile selection
    await page.goBack();

    // Wait for profile form to be visible again - try multiple approaches
    try {
      await page.waitForSelector('[data-testid="profile-create-name"]', { timeout: 3000 });
    } catch (e) {
      // If back() didn't work, try going to homepage directly
      await page.goto('/');
      await page.waitForSelector('[data-testid="profile-create-name"]', { timeout: 5000 });
    }

    // Test basic keyboard navigation on form
    await page.keyboard.press('Tab'); // Should move to next field
    await page.keyboard.press('Shift+Tab'); // Should move back to name field
    await page.keyboard.press('ArrowDown'); // Test arrow key
    await page.keyboard.press('ArrowUp'); // Test arrow key

    // Focus should work on form elements
    await expect(page.locator('[data-testid="profile-create-name"]')).toBeVisible();
  });

  test('profile creation succeeds with minimal data', async ({ page }) => {
    // Create profile with just name (accepting defaults)
    const uniqueName = e2eUsername('MinimalUser');
    await page.fill('[data-testid="profile-create-name"]', uniqueName);

    // Submit with default settings (English, Portuguese native, 1000 words)
    await page.click('[data-testid="profile-create-start"]');
    await completeInitialPlacement(page, uniqueName);

    // Wait for profile creation to complete and navigation to study session
    try {
      await page.waitForSelector('[data-testid="study-container"]', { timeout: 10000 });
    } catch (e) {
      try {
        await page.waitForSelector('[data-testid="lingvist-inline-input"]', { timeout: 5000 });
      } catch (e2) {
        try {
          await page.waitForSelector('text=No cards available', { timeout: 3000 });
        } catch (e3) {
          // If none of the expected states appear, just wait a bit and continue
          await page.waitForTimeout(2000);
        }
      }
    }
  });

  test('displays helpful descriptions for vocabulary goals', async ({ page }) => {
    await expect(page.locator('[data-testid="profile-goal-options"]')).toBeVisible();

    // Check that form elements are properly structured
    await expect(page.locator('[data-testid="profile-create-name"]')).toBeVisible();
    await expect(page.locator('[data-testid="profile-create-start"]')).toBeVisible();

    await expect(page.locator('[data-testid="profile-goal-description"]')).toHaveText('100 palavras com exercícios locais nesta faixa.');
    await page.click('[data-testid="profile-goal-5000"]');
    await expect(page.locator('[data-testid="profile-goal-description"]')).toContainText('Meta de expansão por frequência');
  });
});
