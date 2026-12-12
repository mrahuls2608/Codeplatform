import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '../support/test';

const pages = [
  { path: '/', style: 'site' },
  { path: '/design', style: 'site' },
  { path: '/design/arena', style: 'arena' },
  { path: '/design/code', style: 'code' },
  { path: '/design/components', style: 'site' },
] as const;

/** Picks a theme the way a person does: by clicking its visible label. */
async function chooseTheme(page: Page, label: 'Device' | 'Light' | 'Dark') {
  await page.locator('fieldset label', { hasText: label }).click();
  await expect(page.getByRole('radio', { name: label })).toBeChecked();
}

const backgroundOf = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => getComputedStyle(el).backgroundColor);

test.describe('layouts', () => {
  for (const { path, style } of pages) {
    test(`${path} uses the ${style} style`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page.locator(`[data-style="${style}"]`)).toBeVisible();
      await expect(page.locator('h1')).toHaveCount(1);
    });
  }

  test('an unknown page returns 404 with a way home', async ({ page }) => {
    const response = await page.goto('/no-such-page');
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: "We couldn't find that page" })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Go to the home page' })).toHaveAttribute(
      'href',
      '/',
    );
  });

  test('keyboard users can skip to the content', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
  });
});

test.describe('themes', () => {
  test('follows a dark device until the user chooses', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/design');
    expect(await page.locator('html').getAttribute('data-theme')).toBeNull();
    expect(await backgroundOf(page, '[data-style="site"]')).toBe('rgb(16, 21, 27)');
  });

  test('a chosen theme applies at once and survives a reload', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/design');
    expect(await backgroundOf(page, '[data-style="site"]')).toBe('rgb(246, 247, 249)');

    await chooseTheme(page, 'Dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await backgroundOf(page, '[data-style="site"]')).toBe('rgb(16, 21, 27)');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked();

    await chooseTheme(page, 'Device');
    expect(await page.locator('html').getAttribute('data-theme')).toBeNull();
    expect(await backgroundOf(page, '[data-style="site"]')).toBe('rgb(246, 247, 249)');
  });

  test('the theme is set before first paint, from the inline boot script', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('codeplatform-theme', 'dark'));
    await page.route('**/_next/static/**/*.js', (route) => route.abort());
    await page.goto('/design');
    // No app JavaScript ran, so only the boot script could have set this.
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });

  test('the Code style stays dark when the site is light', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('codeplatform-theme', 'light'));
    await page.goto('/design/code');
    expect(await backgroundOf(page, '[data-style="code"]')).toBe('rgb(14, 19, 24)');
    const text = await page
      .locator('[data-style="code"]')
      .evaluate((el) => getComputedStyle(el).color);
    expect(text).toBe('rgb(231, 236, 241)');
  });
});

test.describe('security', () => {
  test('pages send a nonce-based CSP, and scripts carry the nonce', async ({ page }) => {
    const violations: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' && /Content Security Policy/i.test(message.text())) {
        violations.push(message.text());
      }
    });

    const response = await page.goto('/design');
    const csp = response?.headers()['content-security-policy'] ?? '';
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toBeTruthy();
    expect(csp).toContain("frame-ancestors 'none'");

    const scriptNonces = await page
      .locator('script')
      .evaluateAll((scripts) => scripts.map((s) => (s as HTMLScriptElement).nonce));
    expect(scriptNonces.length).toBeGreaterThan(0);
    for (const value of scriptNonces) expect(value).toBe(nonce);

    await chooseTheme(page, 'Dark');
    expect(violations).toEqual([]);
  });

  test('every page gets a different nonce', async ({ request }) => {
    const nonceOf = async () =>
      /'nonce-([^']+)'/.exec(
        (await request.get('/')).headers()['content-security-policy'] ?? '',
      )?.[1];
    expect(await nonceOf()).not.toBe(await nonceOf());
  });

  test('HTTPS pages upgrade insecure requests; plain-HTTP test pages do not', async ({
    request,
  }) => {
    // Straight to the web app, past the HTTPS test proxy the nightly WebKit run uses.
    const csp = async (headers: Record<string, string> = {}) =>
      (await request.get('http://127.0.0.1:3100/', { headers })).headers()[
        'content-security-policy'
      ] ?? '';
    expect(await csp({ 'X-Forwarded-Proto': 'https' })).toContain('upgrade-insecure-requests');
    expect(await csp()).not.toContain('upgrade-insecure-requests');
  });

  test('responses carry the security headers and hide the framework', async ({ request }) => {
    const headers = (await request.get('/')).headers();
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['x-powered-by']).toBeUndefined();
  });

  test('/healthz answers for the container health check', async ({ request }) => {
    const response = await request.get('/healthz');
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });
});

test.describe('accessibility (axe, WCAG 2.2 AA)', () => {
  for (const scheme of ['light', 'dark'] as const) {
    for (const { path } of pages) {
      test(`${path} in ${scheme} has no violations`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto(path);
        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
      });
    }
  }
});
