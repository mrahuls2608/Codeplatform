import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '../support/test';

const pages = [
  { path: '/', style: 'landing' },
  { path: '/design', style: 'site' },
  { path: '/design/arena', style: 'arena' },
  { path: '/design/code', style: 'code' },
  { path: '/design/components', style: 'site' },
] as const;

/** Picks a theme the way a person does: by clicking its visible label. */
async function chooseTheme(page: Page, label: 'Normal' | 'Relax' | 'Focus' | 'Light') {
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

test.describe('colour modes', () => {
  test('follows the device until the user chooses: Normal when dark, Light when light', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/design');
    expect(await page.locator('html').getAttribute('data-theme')).toBeNull();
    expect(await backgroundOf(page, '[data-style="site"]')).toBe('rgb(20, 12, 13)');
    await expect(page.getByRole('radio', { name: 'Normal' })).toBeChecked();

    await page.emulateMedia({ colorScheme: 'light' });
    expect(await backgroundOf(page, '[data-style="site"]')).toBe('rgb(244, 241, 234)');
    await expect(page.getByRole('radio', { name: 'Light' })).toBeChecked();
  });

  test('each mode applies at once and survives a reload', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/design');
    for (const [label, mode, background] of [
      ['Relax', 'relax', 'rgb(7, 17, 29)'],
      ['Focus', 'focus', 'rgb(7, 18, 14)'],
      ['Normal', 'normal', 'rgb(20, 12, 13)'],
      ['Light', 'light', 'rgb(244, 241, 234)'],
    ] as const) {
      await chooseTheme(page, label);
      await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
      expect(await backgroundOf(page, '[data-style="site"]')).toBe(background);
    }

    await chooseTheme(page, 'Focus');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'focus');
    await expect(page.getByRole('radio', { name: 'Focus' })).toBeChecked();
  });

  test('the mode is set before first paint, from the inline boot script', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('codeplatform-theme', 'relax'));
    await page.route('**/_next/static/**/*.js', (route) => route.abort());
    await page.goto('/design');
    // No app JavaScript ran, so only the boot script could have set this.
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'relax');
  });

  test('an older "dark" choice becomes Normal', async ({ page }) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem('codeplatform-theme', 'dark');
        sessionStorage.setItem('seeded', '1');
      }
    });
    await page.goto('/design');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'normal');
    expect(await page.evaluate(() => localStorage.getItem('codeplatform-theme'))).toBe('normal');
  });

  test('the Code style stays dark when the site is Light', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('codeplatform-theme', 'light'));
    await page.goto('/design/code');
    expect(await backgroundOf(page, '[data-style="code"]')).toBe('rgb(17, 10, 11)');
    const text = await page
      .locator('[data-style="code"]')
      .evaluate((el) => getComputedStyle(el).color);
    expect(text).toBe('rgb(251, 241, 234)');
  });

  test('the Code style follows a chosen dark mode', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('codeplatform-theme', 'relax'));
    await page.goto('/design/code');
    expect(await backgroundOf(page, '[data-style="code"]')).toBe('rgb(6, 14, 24)');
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

    await chooseTheme(page, 'Relax');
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
