import { expect, test } from '@playwright/test';

test.describe('ZenLang critical user journeys', () => {
  test('completes IDLE -> ENCODE -> MASKED -> REVEAL -> Remembered & Forgot flow with 350ms debounce', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.clock.install();
    await page.goto('/');

    // 1. IDLE state: calm blank screen with single Play icon
    const playButton = page.getByTestId('start-stream-button');
    await expect(playButton).toBeVisible();
    await expect(page.getByRole('heading', { name: 'ZenLang' })).toBeVisible();

    // Start via Play click -> ENCODE
    await playButton.click();
    const cardShell = page.getByTestId('zen-card-shell');
    await expect(cardShell).toHaveAttribute('data-stream-state', 'ENCODE');

    const firstSpanishWord = await page.getByTestId('spanish-word').textContent();
    expect(firstSpanishWord?.trim().length).toBeGreaterThan(0);
    await expect(page.getByTestId('english-cue')).toBeVisible();
    await expect(page.getByTestId('encode-timer-line')).toBeVisible();
    await expect(page.getByTestId('translate-word-button')).toBeVisible();
    await expect(page.getByTestId('speak-word-button')).toBeVisible();
    await expect(page.getByTestId('speak-sentence-button')).toBeVisible();

    // 2. Advance 30s encode timer -> automatically transitions to MASKED (never auto-advances)
    await page.clock.runFor(30_200);
    await expect(cardShell).toHaveAttribute('data-stream-state', 'MASKED');

    // Wait an extended period to verify MASKED waits indefinitely
    await page.clock.runFor(120_000);
    await expect(cardShell).toHaveAttribute('data-stream-state', 'MASKED');

    // 3. Space reveals Spanish word and enters REVEAL
    await page.keyboard.press('Space');
    await expect(cardShell).toHaveAttribute('data-stream-state', 'REVEAL');

    // 350ms debounce protects against accidental double-tap
    await page.clock.runFor(100);
    await page.keyboard.press('Space');
    await expect(cardShell).toHaveAttribute('data-stream-state', 'REVEAL');
    await expect(page.getByTestId('spanish-word')).toHaveText(firstSpanishWord ?? '');

    // After 350ms debounce, ArrowRight grades Remembered -> immediately loads next word in ENCODE
    await page.clock.runFor(300);
    await page.keyboard.press('ArrowRight');
    await expect(cardShell).toHaveAttribute('data-stream-state', 'ENCODE');
    await expect(page.getByTestId('daily-progress-widget')).toBeVisible();
    await expect(page.getByTestId('daily-total-count')).toHaveText('1');
    await expect(page.getByTestId('daily-progress-pie')).toBeVisible();
    await expect(page.getByTestId('daily-new-percent')).toHaveText('100% new');

    // Clicking the pie widget opens the scrollable modal with today's new words & translations
    await page.getByTestId('daily-progress-trigger').click();
    await expect(page.getByTestId('today-words-modal')).toBeVisible();
    await expect(page.getByTestId('today-word-item')).toHaveCount(1);
    await expect(page.getByTestId('today-word-item').first()).toContainText(firstSpanishWord ?? '');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('today-words-modal')).toBeHidden();

    const secondSpanishWord = await page.getByTestId('spanish-word').textContent();
    expect(secondSpanishWord).not.toBe(firstSpanishWord);

    // Verify Forgot button path as well
    await page.clock.runFor(30_200);
    await expect(cardShell).toHaveAttribute('data-stream-state', 'MASKED');
    await page.getByTestId('zen-card').click();
    await expect(cardShell).toHaveAttribute('data-stream-state', 'REVEAL');
    await page.clock.runFor(400);
    await page.getByTestId('grade-forgot-button').click();
    await expect(cardShell).toHaveAttribute('data-stream-state', 'ENCODE');

    expect(errors).toEqual([]);
  });

  test('supports theme toggle, vocal/silent mode, encode duration, custom words, and persistence', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');

    // Toggle silent mode from top utility bar
    const vocalToggle = page.getByTestId('vocal-mode-toggle');
    await expect(vocalToggle).toHaveAttribute('aria-pressed', 'true');
    await vocalToggle.click();
    await expect(vocalToggle).toHaveAttribute('aria-pressed', 'false');

    // Open settings drawer
    await page.getByTestId('settings-toggle').click();
    await expect(page.getByTestId('settings-drawer')).toBeVisible();

    // Switch to Aizome Dark theme
    await page.getByTestId('theme-dark').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // Switch duration before next word to 10s
    await page.getByTestId('duration-10').click();
    await expect(page.getByTestId('duration-10')).toHaveAttribute('aria-checked', 'true');

    // Switch speech speed to 0.7x
    await page.getByTestId('speech-rate-0.7').click();
    await expect(page.getByTestId('speech-rate-0.7')).toHaveAttribute('aria-checked', 'true');

    // Add a custom word via separate Español, English & Sentence inputs
    const addButton = page.getByTestId('add-custom-word-button');
    await expect(addButton).toBeDisabled();
    await page.getByTestId('custom-word-es').fill('el sosiego');
    await expect(addButton).toBeDisabled();
    await page.getByTestId('custom-word-en').fill('stillness');
    await page.getByTestId('custom-word-sentence').fill('Busco un momento de sosiego.');
    await expect(addButton).toBeEnabled();
    await addButton.click();

    // Duplicate check triggers confirmation modal for an existing built-in word
    await page.getByTestId('custom-word-es').fill('casa');
    await page.getByTestId('custom-word-en').fill('home');
    await addButton.click();
    await expect(page.getByTestId('duplicate-word-modal')).toBeVisible();
    await expect(page.getByTestId('duplicate-es')).toHaveText('la casa');
    await page.getByTestId('duplicate-cancel-button').click();
    await expect(page.getByTestId('duplicate-word-modal')).toBeHidden();

    // Confirm row appears in the scrollable live-editable table and live edit works
    const enCell = page.getByTestId('custom-table-en-input').first();
    await expect(enCell).toHaveValue('stillness');
    await enCell.fill('calmness');
    await enCell.press('Enter');
    await expect(enCell).toHaveValue('calmness');

    // Close drawer via Escape
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('settings-drawer')).toBeHidden();

    // Reload page and confirm persistence
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByTestId('vocal-mode-toggle')).toHaveAttribute('aria-pressed', 'false');

    // Start stream with Space and confirm the custom word surfaces immediately with edited translation
    await page.keyboard.press('Space');
    await expect(page.getByTestId('zen-card-shell')).toHaveAttribute('data-stream-state', 'ENCODE');
    await expect(page.getByTestId('spanish-word')).toHaveText('el sosiego');
    await expect(page.getByTestId('english-cue')).toHaveText('calmness');
    await expect(page.getByTestId('example-es')).toHaveText('Busco un momento de sosiego.');

    // Pressing ArrowRight during ENCODE (after debounce) marks remembered and advances to next word
    await page.waitForTimeout(400);
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('zen-card-shell')).toHaveAttribute('data-stream-state', 'ENCODE');
    await expect(page.getByTestId('spanish-word')).not.toHaveText('el sosiego');

    // Clicking the ZenLang header wordmark returns to home page (IDLE)
    await page.getByTestId('home-button').click();
    await expect(page.getByTestId('start-stream-button')).toBeVisible();

    expect(errors).toEqual([]);
  });
});
