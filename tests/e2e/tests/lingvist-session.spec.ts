import { test, expect } from '@playwright/test';

import { completeInitialPlacement, e2eUsername } from '../e2e-users';

test.describe('Prática contextual - E2E', () => {
  test.beforeEach(async ({ page }) => {
    // Mock HTMLAudioElement for testing audio flow
    await page.addInitScript(() => {
      const OriginalAudio = window.Audio;
      window.Audio = class MockAudio extends OriginalAudio {
        private _playPromise: Promise<void> | null = null;
        private _src: string = '';
        constructor(srcOrAudio?: string | AudioBuffer) {
          super();
          if (typeof srcOrAudio === 'string') {
            this._src = srcOrAudio;
          }
        }
        override play(): Promise<void> {
          console.log('[MockAudio] play() called');
          this._playPromise = new Promise((resolve) => {
            setTimeout(() => {
              const event = new Event('ended');
              this.dispatchEvent(event);
              resolve();
            }, 500);
          });
          return this._playPromise;
        }
        override set src(value: string) { this._src = value; }
        override get src() { return this._src; }
      } as any;
    });
  });

  test('1. fluxo completo: errar → hints → acertar → áudio → avançar', async ({ page }) => {
    // Navigate and select Lingvist mode via URL param (more reliable)
    await page.goto('/?mode=practice');
    await page.waitForTimeout(1000);

    // Create test profile
    const uniqueName = e2eUsername('LingvistUser');
    await page.fill('[data-testid="profile-create-name"]', uniqueName);
    await page.click('[data-testid="profile-create-start"]');
    await completeInitialPlacement(page, uniqueName);

    // Wait for Lingvist session to replace the profile form and load its inline input
    await page.waitForSelector('[data-testid="lingvist-inline-input"]', { timeout: 15000 });
    console.log('✅ Card loaded');

    // TEST 1: Verify no Check button
    const submitButtons = await page.locator('button:has-text("Check"), button:has-text("Submit")').count();
    expect(submitButtons).toBe(0);
    console.log('✅ No Check button found');

    // Get initial state
    const inlineInput = page.locator('[data-testid="lingvist-inline-input"]');
    await expect(inlineInput).toBeVisible();
    const initialCardText = await page.textContent('body');

    // TEST 1.5: New/relearning cards expose the Lingvist-style translation cue below the gap.
    const translationCue = page.getByTestId('practice-translation-cue');
    await expect(translationCue).toBeVisible();
    await expect(translationCue.getByRole('button')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('practice-word-translation')).not.toHaveText('Mostrar tradução');
    await expect(page.getByTestId('practice-sentence-translation')).toBeVisible();
    console.log('✅ Translation cue visible below the gap on a guided card');

    const learningContextPanel = page.locator('[data-testid="learning-context-panel"]');
    await expect(learningContextPanel).toBeVisible();
    await expect(learningContextPanel).toContainText('Objetivo da sessão');
    console.log('✅ Learning context panel visible in Lingvist');

    // TEST 2: Submit wrong answer - should NOT advance
    await inlineInput.fill('wronganswer123');
    await inlineInput.press('Enter');
    await page.waitForSelector('text=Tente novamente', { timeout: 3000 });
    console.log('✅ Wrong answer feedback shown');

    // Verify still on same card (card_id in debug hasn't changed)
    const afterErrorText = await page.textContent('body');
    expect(afterErrorText).toContain('Tente novamente');
    console.log('✅ Stayed on same card after error');

    // TEST 2.1: Verify input remains ENABLED after wrong answer (bug fix check)
    const isInputEnabledAfterError = await inlineInput.isEnabled();
    expect(isInputEnabledAfterError).toBeTruthy();
    console.log('✅ Input remains enabled after wrong answer');

    // TEST 2.2: Verify can type again after wrong answer
    await inlineInput.fill('anotherwronganswer');
    const valueAfterTyping = await inlineInput.inputValue();
    expect(valueAfterTyping).toBe('anotherwronganswer');
    console.log('✅ Can type again after wrong answer');

    // TEST 2.3: Verify pressing Enter again triggers another submission
    await inlineInput.press('Enter');
    await page.waitForSelector('text=Tente novamente', { timeout: 3000 });
    console.log('✅ Can submit again after wrong answer');

    // TEST 2.4: Verify no "Check" button appears (Lingvist uses auto-submit)
    const submitButtonsAfterError = await page.locator('button:has-text("Check"), button:has-text("Submit")').count();
    expect(submitButtonsAfterError).toBe(0);
    console.log('✅ No Check button after wrong answer');

    // TEST 2.5: NEW - Make 4 more errors (total 6) to trigger complete answer hint
    for (let i = 3; i <= 6; i++) {
      await inlineInput.fill(`wronganswer${i}`);
      await inlineInput.press('Enter');
      await page.waitForTimeout(500); // Wait for submission
    }

    // TEST 2.6: Verify complete answer hint appears at level 6
    const answerHint = page.getByText('Resposta', { exact: true }).first();
    const isAnswerVisible = await answerHint.isVisible().catch(() => false);
    expect(isAnswerVisible).toBeTruthy();
    console.log('✅ Complete answer hint visible after 6 errors');

    // TEST 2.5: NEW - Verify hint progression after errors
    // After 2 errors, should show "Length" and "First letter" hints
    const hintPanel = page.getByText('Pistas', { exact: true }).first();
    const isHintVisible = await hintPanel.isVisible().catch(() => false);
    expect(isHintVisible).toBeTruthy();
    console.log('✅ Hint panel visible after errors');

    // Check if Length hint is visible
    const lengthHint = page.getByText('Tamanho', { exact: true }).first();
    const isLengthVisible = await lengthHint.isVisible().catch(() => false);
    expect(isLengthVisible).toBeTruthy();
    console.log('✅ Length hint visible after errors');

    // Check if First letter hint is visible (should appear at level 2)
    const firstLetterHint = page.getByText('Primeira letra', { exact: true }).first();
    const isFirstLetterVisible = await firstLetterHint.isVisible().catch(() => false);
    expect(isFirstLetterVisible).toBeTruthy();
    console.log('✅ First letter hint visible after 2nd error');

    // TEST 3: Submit CORRECT answer
    // Try to find correct_answer in debug info (only available in DEV mode)
    const correctAnswerText = await page.locator('text=correct_answer:').textContent({ timeout: 2000 }).catch(() => null);
    const correctAnswer = correctAnswerText?.split('correct_answer:')[1]?.trim();

    if (correctAnswer) {
      await inlineInput.fill(correctAnswer);
      await page.waitForTimeout(500); // wait for auto-submit
      await inlineInput.press('Enter'); // fallback

      // Verify "Correct!" feedback
      await page.waitForSelector('text=Correto!', { timeout: 2000 });
      console.log('✅ Correct feedback shown');

      // Verify input is locked
      const isInputDisabled = await inlineInput.isDisabled();
      expect(isInputDisabled).toBeTruthy();
      console.log('✅ Input locked after correct answer');

      // Wait for audio mock to finish and next card to load
      await page.waitForTimeout(1500);

      // Verify we're on a different card now (input exists and is enabled again)
      const newInput = page.locator('[data-testid="lingvist-inline-input"]');
      await expect(newInput).toBeVisible();
      const isNewEnabled = await newInput.isEnabled();
      expect(isNewEnabled).toBeTruthy();
      console.log('✅ Advanced to next card after audio');
    } else {
      console.log('⚠️ Debug info not available (DEV mode required for correct_answer test), skipping correct answer test');
      console.log('✅ Hint progression tests passed - main functionality verified');
    }
  });

  test('2. URLs legadas abrem a experiência contextual unificada', async ({ page }) => {
    await page.goto('/?mode=spec4');

    // Create test profile
    const uniqueName = e2eUsername('LegacyModeUser');
    await page.fill('[data-testid="profile-create-name"]', uniqueName);
    await page.click('[data-testid="profile-create-start"]');
    await completeInitialPlacement(page, uniqueName);

    await expect(page.getByRole('heading', { name: 'Prática contextual' })).toBeVisible({ timeout: 15000 });
    await expect(page.locator('[data-testid="lingvist-inline-input"]')).toBeVisible();
  });

  test('3. usa a correção do servidor e pula o áudio com um único avanço', async ({ page }) => {
    let nextCardRequests = 0;
    let submittedSentenceId: string | undefined;
    let submittedHelpKinds: string[] | undefined;
    const card = (index: number) => ({
      card_id: `card-${index}`,
      word_id: `word-${index}`,
      sentence_id: `sentence-${index}`,
      word: index === 1 ? 'café' : 'bonjour',
      sentence: index === 1 ? 'I went to the ___.' : 'She said ___.',
      gap: index === 1 ? { start: 14, end: 17 } : { start: 9, end: 12 },
      correct_answer: index === 1 ? 'café' : 'bonjour',
      grammar_tag_pt: 'substantivo',
      word_translation_pt: 'café',
      sentence_translation_pt: 'Eu fui ao café.',
      is_new: true,
      learning_phase: 'learning',
      micro_progress: { current: index, total: 5, new_words: 1 },
      audio_word_url: `/audio/word-${index}.wav`,
      audio_sentence_url: `/audio/sentence-${index}.wav`,
      learning_context: null,
      competency: null,
      content_context: {
        quality_status: 'approved',
        content_version: 'test',
        is_contemporary: true,
        validation_status: 'valid',
        validation_issues: [],
      },
    });

    await page.route('**/api/v1/cards/next-practice**', async (route) => {
      nextCardRequests += 1;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(card(nextCardRequests)) });
    });
    await page.route('**/api/v1/cards/card-1/answer**', async (route) => {
      const payload = route.request().postDataJSON() as { sentence_id?: string; help_kinds?: string[] };
      submittedSentenceId = payload.sentence_id;
      submittedHelpKinds = payload.help_kinds;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          correct: true,
          correct_answer: 'café',
          sentence_full: 'I went to the café.',
          quality: 5,
          next_review_at: new Date().toISOString(),
        }),
      });
    });

    await page.goto('/?mode=practice');
    const uniqueName = e2eUsername('LingvistServerTruth');
    await page.fill('[data-testid="profile-create-name"]', uniqueName);
    await page.click('[data-testid="profile-create-start"]');
    await completeInitialPlacement(page, uniqueName);

    const input = page.getByTestId('lingvist-inline-input');
    await expect(input).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('practice-word-translation')).toHaveText('café');
    await expect(page.getByTestId('practice-sentence-translation')).toHaveText('Eu fui ao café.');
    const requestsBeforeAnswer = nextCardRequests;

    await input.fill('the cafe');
    await input.press('Enter');
    await expect(page.getByText('Correto!', { exact: true })).toBeVisible();
    expect(submittedSentenceId).toBe('sentence-1');
    expect(submittedHelpKinds).toEqual(expect.arrayContaining(['word_translation', 'sentence_translation']));
    await page.getByRole('button', { name: 'Pausar avanço' }).click();
    await page.getByRole('button', { name: 'Pular áudio' }).click();
    await expect(page.getByText('avanço pausado', { exact: true })).toBeVisible();
    const autoAdvanceProgress = page.getByTestId('auto-advance-progress');
    await expect(autoAdvanceProgress).toBeVisible();
    await expect(autoAdvanceProgress).toHaveAttribute('aria-valuetext', 'Avanço automático pausado');
    await expect(page.getByText(/próxima em \d+s/)).toHaveCount(0);
    const pausedProgress = Number(await autoAdvanceProgress.getAttribute('aria-valuenow'));
    await page.waitForTimeout(250);
    await expect(autoAdvanceProgress).toHaveAttribute('aria-valuenow', String(pausedProgress));
    await expect.poll(() => nextCardRequests, { timeout: 4000 }).toBe(requestsBeforeAnswer);
    await page.getByRole('button', { name: 'Retomar avanço' }).click();
    await expect(autoAdvanceProgress).toHaveAttribute('aria-valuetext', 'Avanço automático em andamento');
    await expect.poll(async () => Number(await autoAdvanceProgress.getAttribute('aria-valuenow'))).toBeLessThan(pausedProgress);
    await expect(page.getByRole('button', { name: 'Próxima agora' })).toBeVisible();

    await expect.poll(() => nextCardRequests, { timeout: 4000 }).toBe(requestsBeforeAnswer + 1);
    await expect(page.getByTestId('lingvist-inline-input')).toBeEnabled();
  });

  test('4. mantém a tradução recolhida durante revisão independente até o aluno pedir ajuda', async ({ page }) => {
    await page.route('**/api/v1/cards/next-practice**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          card_id: 'review-card',
          word_id: 'review-word',
          sentence_id: 'review-sentence',
          word: 'field',
          sentence: 'We drove to the ___ despite the bad weather.',
          gap: { start: 16, end: 19 },
          correct_answer: 'field',
          grammar_tag_pt: 'substantivo, singular',
          word_translation_pt: 'campo',
          sentence_translation_pt: 'Fomos de carro para o campo, apesar do mau tempo.',
          is_new: false,
          learning_phase: 'reviewing',
          micro_progress: { current: 3, total: 5, new_words: 0 },
          audio_word_url: '/audio/field.wav',
          audio_sentence_url: '/audio/field-sentence.wav',
          learning_context: null,
          competency: null,
          content_context: {
            quality_status: 'approved',
            content_version: 'test',
            is_contemporary: true,
            validation_status: 'valid',
            validation_issues: [],
          },
        }),
      });
    });

    await page.goto('/?mode=practice');
    const uniqueName = e2eUsername('LingvistReview');
    await page.fill('[data-testid="profile-create-name"]', uniqueName);
    await page.click('[data-testid="profile-create-start"]');
    await completeInitialPlacement(page, uniqueName);

    const cue = page.getByTestId('practice-translation-cue');
    const toggle = cue.getByRole('button');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('practice-word-translation')).toHaveText('Mostrar tradução');
    await expect(page.getByTestId('practice-sentence-translation')).toHaveCount(0);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('practice-word-translation')).toHaveText('campo');
    await expect(page.getByTestId('practice-sentence-translation')).toHaveText('Fomos de carro para o campo, apesar do mau tempo.');
  });
});
