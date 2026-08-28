import { expect, test, type Page } from '@playwright/test';
import { acceptCloudChatConsentIfShown, completeInitialPlacement, e2eUsername } from '../e2e-users';

const VIEWPORTS = [
  { name: 'notebook 2560x1600 a 175%', width: 1463, height: 780, wide: false },
  { name: 'monitor 4K a 150%', width: 2560, height: 1320, wide: true },
] as const;

const expectNoHorizontalOverflow = async (page: Page) => {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);
};

const expectModePickerFits = async (page: Page) => {
  const modes = page.locator('[data-testid^="mode-picker-"]');
  await expect(modes).toHaveCount(4);
  const dimensions = await modes.evaluateAll((buttons) => buttons.map((button) => ({
    clientWidth: button.clientWidth,
    scrollWidth: button.scrollWidth,
    clientHeight: button.clientHeight,
    scrollHeight: button.scrollHeight,
  })));
  expect(dimensions.every((item) => (
    item.scrollWidth <= item.clientWidth && item.scrollHeight <= item.clientHeight
  ))).toBe(true);

  const boxes = await Promise.all(
    Array.from({ length: 4 }, (_, index) => modes.nth(index).boundingBox()),
  );
  expect(boxes.every(Boolean)).toBe(true);
  expect(Math.abs(boxes[0]!.y - boxes[1]!.y)).toBeLessThan(1);
  expect(boxes[2]!.y).toBeGreaterThanOrEqual(boxes[0]!.y + boxes[0]!.height);
  expect(Math.abs(boxes[2]!.y - boxes[3]!.y)).toBeLessThan(1);
};

const box = async (page: Page, selector: string) => {
  const bounds = await page.locator(selector).boundingBox();
  expect(bounds).not.toBeNull();
  return bounds!;
};

for (const viewport of VIEWPORTS) {
  test(`reorganiza onboarding e sessões no ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/');

    const onboarding = await box(page, '[data-testid="profile-selection-layout"]');
    const onboardingPanel = await box(page, '[data-testid="profile-selection-panel"]');
    expect(onboarding.width).toBeGreaterThan(viewport.wide ? 1750 : 1250);
    expect(onboardingPanel.y + onboardingPanel.height).toBeLessThanOrEqual(viewport.height + 5);
    await expectModePickerFits(page);
    await expectNoHorizontalOverflow(page);

    const username = e2eUsername(viewport.wide ? 'ResponsiveWide' : 'ResponsiveNotebook');
    await page.getByTestId('profile-create-name').fill(username);
    await page.getByTestId('profile-create-start').click();
    await completeInitialPlacement(page, username);
    await expect(page.getByTestId('practice-layout')).toBeVisible();
    const practice = await box(page, 'main.adaptive-frame');
    const practicePrimary = await box(page, '[data-testid="practice-layout"] > section');
    const practiceAside = await box(page, '[data-testid="practice-layout"] > aside');
    expect(practice.width).toBeGreaterThan(viewport.wide ? 1750 : 1250);
    if (viewport.wide) {
      expect(practiceAside.x).toBeGreaterThanOrEqual(practicePrimary.x + practicePrimary.width);
    } else {
      expect(practiceAside.y).toBeGreaterThanOrEqual(practicePrimary.y + practicePrimary.height);
    }
    await expectNoHorizontalOverflow(page);

    await page.getByTestId('mode-picker-speaking').click();
    await expect(page.getByTestId('speaking-layout')).toBeVisible();
    const speaking = await box(page, '[data-testid="speaking-layout"]');
    expect(speaking.width).toBeGreaterThan(viewport.wide ? 1500 : 1100);
    await expect(page.getByText('Perceba pausas, sílabas fortes e ligação entre palavras.')).not.toBeVisible();
    await expectNoHorizontalOverflow(page);

    await page.getByTestId('mode-picker-chat').click();
    await acceptCloudChatConsentIfShown(page);
    await expect(page.getByTestId('chat-coach-layout')).toBeVisible();
    const chat = await box(page, '[data-testid="chat-coach-layout"]');
    expect(chat.width).toBeGreaterThan(viewport.wide ? 1900 : 1400);
    expect(chat.width).toBeLessThanOrEqual(1921);
    if (viewport.wide) expect(chat.x).toBeGreaterThan(250);
    await expectNoHorizontalOverflow(page);
  });
}
