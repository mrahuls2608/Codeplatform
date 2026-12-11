import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { signUp } from '../support/auth';

async function axe(page: Page) {
  const violations = (
    await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
  ).violations.map((v) => `${v.id}: ${v.help}`);
  expect(violations).toEqual([]);
}

async function solveAddTwoNumbers(page: Page) {
  await page.goto('/questions/add-two-numbers');
  const editor = page.getByRole('textbox', { name: /code$/ });
  await editor.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText('def solve(a, b):\n    return a + b');
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(
    page.getByRole('region', { name: 'Result' }).getByText('Accepted').first(),
  ).toBeVisible();
}

async function admin(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  const person = await signUp(page);
  const response = await page.request.post('http://127.0.0.1:3101/__fake/role', {
    data: { email: person.email, role: 'ADMIN' },
  });
  expect(response.ok()).toBe(true);
  await page.reload();
  return page;
}

test.describe('profile and history (PROF-1, PRAC-3)', () => {
  test('a solve shows on the public profile and in the history', async ({ page, browser }) => {
    const person = await signUp(page);
    await page.goto(`/users/${person.username}`);
    await expect(page.getByRole('heading', { level: 1, name: person.username })).toBeVisible();
    await expect(page.getByRole('definition').first()).toHaveText('0');

    await solveAddTwoNumbers(page);
    await page.goto('/');
    await page.getByRole('button', { name: `Account: ${person.username}` }).click();
    await page.getByRole('menuitem', { name: 'Submissions' }).click();
    await expect(page).toHaveURL('/submissions');
    const row = page.getByRole('row', { name: /Add Two Numbers/ });
    await expect(row.getByText('Accepted')).toBeVisible();
    await expect(row).toContainText('Python');

    await page.getByRole('button', { name: `Account: ${person.username}` }).click();
    await page.getByRole('menuitem', { name: 'Profile' }).click();
    await expect(page).toHaveURL(`/users/${person.username}`);
    const stats = page.getByRole('term');
    await expect(stats.filter({ hasText: 'Solved' }).locator('+ dd')).toHaveText('1');
    await expect(stats.filter({ hasText: 'Current streak' }).locator('+ dd')).toHaveText('1 day');
    // The email never appears on a profile (AC-PROF-1.1).
    await expect(page.getByRole('main').getByText(person.email)).toHaveCount(0);

    // Anyone can read it, signed in or not.
    const guest = await (await browser.newContext()).newPage();
    await guest.goto(`/users/${person.username}`);
    await expect(guest.getByRole('heading', { level: 1, name: person.username })).toBeVisible();
  });

  test('an unknown person is not found; history needs sign-in', async ({ page }) => {
    expect((await page.goto('/users/nobody-at-all'))?.status()).toBe(404);
    await page.goto('/submissions');
    await expect(page).toHaveURL(/\/signin\?returnTo=%2Fsubmissions/);
  });

  test('an empty history points to the questions', async ({ page }) => {
    await signUp(page);
    await page.goto('/submissions');
    await expect(page.getByRole('link', { name: 'Pick a question' })).toBeVisible();
  });
});

test.describe('judges page (ADMIN-3, ADMIN-4)', () => {
  test('shows the queue and judges, and turning a judge off needs a reason', async ({
    browser,
  }) => {
    const page = await admin(browser);
    await page.goto('/admin/system');
    await expect(page.getByRole('link', { name: 'System' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // Open alerts first, then backup ages (docs/architecture.md, section 12).
    await expect(page.getByRole('region', { name: 'Alerts' })).toContainText(
      'A submission has waited 72 s for a judge',
    );
    const backups = page.getByRole('region', { name: 'Backups' });
    await expect(
      backups.getByRole('term').filter({ hasText: 'Disk used' }).locator('+ dd'),
    ).toHaveText('42%');
    await axe(page);
    await expect(page.getByText('judge-1')).toBeVisible();
    await expect(
      page
        .getByRole('region', { name: 'Judges' })
        .getByRole('listitem')
        .filter({ hasText: 'judge-2' }),
    ).toContainText('Not seen');

    await page.getByRole('button', { name: 'Turn off judge-1' }).click();
    const dialog = page.getByRole('dialog', { name: 'Turn off judge-1' });
    await dialog.getByRole('button', { name: 'Turn off' }).click();
    await expect(dialog.getByText('Say why, for the audit log.')).toBeVisible();
    await dialog.getByLabel('Reason').fill('Kernel update');
    await dialog.getByRole('button', { name: 'Turn off' }).click();
    await expect(page.getByText('judge-1 turned off', { exact: true })).toBeVisible();
    await expect(
      page
        .getByRole('region', { name: 'Judges' })
        .getByRole('listitem')
        .filter({ hasText: 'judge-1' }),
    ).toContainText('Turned off');
    await page.getByRole('button', { name: 'Turn on judge-1' }).click();
    await page.getByLabel('Reason').fill('Back up');
    await page.getByRole('dialog').getByRole('button', { name: 'Turn on' }).click();
    await expect(page.getByText('judge-1 turned on', { exact: true })).toBeVisible();
  });

  test('a judge error can be rejudged', async ({ browser }) => {
    const page = await admin(browser);
    await page.goto('/admin/system');
    await page.getByRole('button', { name: /^Rejudge submission/ }).click();
    await page.getByLabel('Reason').fill('Judge was restarted');
    await page.getByRole('dialog').getByRole('button', { name: 'Rejudge' }).click();
    await expect(page.getByText('Back in the queue', { exact: true })).toBeVisible();
  });

  test('other people get "not found"', async ({ page }) => {
    await signUp(page);
    expect((await page.goto('/admin/system'))?.status()).toBe(404);
  });
});

for (const scheme of ['light', 'dark'] as const) {
  test(`profile, history and judges pages pass axe in ${scheme}`, async ({ browser }) => {
    const page = await admin(browser);
    await page.emulateMedia({ colorScheme: scheme });
    await solveAddTwoNumbers(page);
    for (const path of ['/submissions', '/admin/system']) {
      await page.goto(path);
      await axe(page);
    }
    const name = (await page.getByRole('button', { name: /^Account: / }).textContent())!.trim();
    await page.goto(`/users/${name}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await axe(page);
  });
}
