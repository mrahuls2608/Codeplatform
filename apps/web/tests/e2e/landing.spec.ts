import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '../support/test';

test.describe('landing page', () => {
  test('shows every section with links into the app', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Get hired.');
    await expect(page.getByRole('link', { name: 'Start free' })).toHaveAttribute('href', '/signup');
    await expect(page.getByRole('link', { name: 'See how it works' })).toHaveAttribute(
      'href',
      '#how',
    );
    for (const heading of [
      'Practise until',
      'Beat the clock',
      'Climb every week',
      'Start coding.',
    ]) {
      await expect(page.getByRole('heading', { name: heading })).toBeAttached();
    }
    await expect(
      page.getByText('Names, scores and ratings on this page are sample data.'),
    ).toBeVisible();
  });

  test('the mode bar switches all four colour modes and keeps the choice', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    const modes = page.getByRole('group', { name: 'Colour mode' });
    const html = page.locator('html');
    for (const [label, theme] of [
      ['Relax', 'relax'],
      ['Focus', 'focus'],
      ['Light', 'light'],
      ['Normal', 'normal'],
    ] as const) {
      await modes.getByRole('button', { name: label }).click();
      await expect(html).toHaveAttribute('data-theme', theme);
      await expect(modes.getByRole('button', { name: label })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    }
    await modes.getByRole('button', { name: 'Focus' }).click();
    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'focus');
  });

  test('the 3D hero draws for real visitors without errors', async ({ browser }) => {
    const context = await browser.newContext();
    // The scene is skipped for automated browsers; pretend to be a person.
    await context.addInitScript(() =>
      Object.defineProperty(navigator, 'webdriver', { get: () => false }),
    );
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto('/');
    const canvas = page.locator('main canvas').first();
    await expect(canvas).toBeAttached();
    await expect
      .poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width), { timeout: 15_000 })
      .toBeGreaterThan(300);
    await page.mouse.wheel(0, 3000);
    await page.waitForTimeout(500);
    expect(errors).toEqual([]);
    await context.close();
  });

  test('with reduced motion the words are already lit and the race is final', async ({
    browser,
  }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.locator('[data-lp="reveal"] [data-on]').first()).toBeAttached();
    await page.locator('#race').scrollIntoViewIfNeeded();
    await expect(page.locator('#race')).toContainText('Final');
    await context.close();
  });

  for (const theme of ['normal', 'relax', 'focus', 'light'] as const) {
    test(`has no accessibility problems in ${theme}`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem('codeplatform-theme', t), theme);
      await page.goto('/');
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    });
  }
});
