import { expect, test } from '@playwright/test';

const VIEWPORTS = [
  { name: 'notebook-175pct', width: 1463, height: 780 },
  { name: 'monitor-4k-150pct', width: 2560, height: 1320 },
] as const;

for (const viewport of VIEWPORTS) {
  test(`onboarding visual permanece estável em ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.route('**/api/v1/users/summaries', (route) => route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify([
        {
          id: '11111111-1111-1111-1111-111111111111',
          username: 'Perfil principal',
          language_preference: 'pt',
          target_language: 'en',
          word_goal_rank: 1000,
          mode: 'lingvist',
          created_at: '2026-08-28T00:00:00',
          stats: { mastered_words: 42, accuracy: 86 },
          placement: null,
        },
      ]),
    }));
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Escolha seu perfil' })).toBeVisible();
    const profileCard = page.getByTestId('profile-card');
    const cardIsFullyVisible = await profileCard.evaluate((card) => {
      const scrollContainer = card.parentElement;
      if (!scrollContainer) return false;
      return card.getBoundingClientRect().bottom <= scrollContainer.getBoundingClientRect().bottom + 1;
    });
    expect(cardIsFullyVisible).toBe(true);

    await expect(page).toHaveScreenshot(`onboarding-${viewport.name}.png`, {
      animations: 'disabled',
      fullPage: false,
      maxDiffPixelRatio: 0.01,
    });
  });
}
