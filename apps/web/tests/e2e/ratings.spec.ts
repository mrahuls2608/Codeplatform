import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '../support/test';
import { signUp } from '../support/auth';

const fake = 'http://127.0.0.1:3101';

async function axe(page: Page) {
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running'),
  );
  // Next streams the <title> in after a refresh; check the settled page.
  await page.waitForFunction(() => document.title !== '');
  const violations = (
    await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
  ).violations.map((v) => `${v.id}: ${v.help}`);
  expect(violations).toEqual([]);
}

/** A signed-in admin in a fresh browser page. */
async function admin(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  const person = await signUp(page);
  await page.request.post(`${fake}/__fake/role`, { data: { email: person.email, role: 'ADMIN' } });
  await page.reload();
  return page;
}

const row = (username: string, rank: number, solved: number) => ({
  rank,
  username,
  solved,
  points: solved,
  lastSolvedSeconds: 600 * rank,
  questions: [],
});

test('admins start a weekly contest with no size limit (RANK-1)', async ({ browser }) => {
  const page = await admin(browser);
  await page.goto('/admin/users');
  await page
    .getByRole('navigation', { name: 'Admin' })
    .getByRole('link', { name: 'Weekly contests' })
    .click();
  await expect(page).toHaveURL('/admin/weekly-contests');
  const title = `Weekly ${Math.random().toString(36).slice(2, 7)}`;
  await page.getByLabel('Title').fill(title);
  await page.getByRole('button', { name: 'Start a contest' }).click();
  await expect(page).toHaveURL(/\/admin\/weekly-contests\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByText('Weekly contest · rated')).toBeVisible();
  // No places field, and solved-and-penalty is the default.
  await expect(page.getByLabel('Places')).toHaveCount(0);
  await axe(page);

  await page.getByRole('link', { name: '← Weekly contests' }).click();
  await expect(page.getByRole('link', { name: title })).toBeVisible();
});

test('ratings are applied once, then show on rankings and profiles (RANK-2, RANK-3)', async ({
  browser,
}) => {
  // Three contestants who finished 1st, 2nd and 3rd.
  const people = [];
  for (let i = 0; i < 3; i++) {
    const p = await (await browser.newContext()).newPage();
    people.push(await signUp(p));
  }
  const page = await admin(browser);
  const title = `Weekly ${Math.random().toString(36).slice(2, 7)}`;
  const created = await page.request.post(`${fake}/__fake/weekly`, {
    data: { title, rows: people.map((p, i) => row(p.username, i + 1, 3 - i)) },
  });
  const { id } = (await created.json()) as { id: string };

  await page.goto(`/admin/weekly-contests/${id}`);
  await expect(page.getByRole('heading', { name: /Results/ })).toContainText('Final');
  await page.getByRole('button', { name: 'Apply ratings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Apply ratings?' });
  await expect(dialog).toBeVisible();
  await axe(page);
  await dialog.getByRole('button', { name: 'Apply ratings' }).click();
  await expect(page.getByText('Ratings applied for 3 people').first()).toBeVisible();
  await expect(page.getByText('Ratings are applied for this contest.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Apply ratings' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Publish questions' }).click();
  await expect(page.getByText('0 questions published').first()).toBeVisible();

  await page.getByRole('link', { name: 'Rankings' }).click();
  await expect(page.getByRole('heading', { name: 'Rankings', level: 1 })).toBeVisible();
  const first = page.getByRole('row').filter({ hasText: people[0]!.username });
  await expect(first).toContainText('1260');
  await expect(first.getByText('1 star', { exact: true })).toBeAttached();
  await axe(page);

  await first.getByRole('link', { name: people[0]!.username }).click();
  await expect(page.getByRole('heading', { name: people[0]!.username })).toBeVisible();
  await expect(page.getByText(/Rank \d+/)).toBeVisible();
  const history = page.getByRole('region', { name: 'Weekly contests' });
  await expect(history.getByRole('row').filter({ hasText: title })).toContainText('+60');
  await axe(page);

  const last = page;
  await last.goto(`/users/${people[2]!.username}`);
  await expect(
    last
      .getByRole('region', { name: 'Weekly contests' })
      .getByRole('row')
      .filter({ hasText: title }),
  ).toContainText('−60');
});

test('people who never entered a weekly contest are not rated', async ({ page }) => {
  const person = await signUp(page);
  await page.goto(`/users/${person.username}`);
  await expect(page.getByText('Not rated yet')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Weekly contests' })).toHaveCount(0);
});
