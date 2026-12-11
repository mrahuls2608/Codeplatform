import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { newPerson, signUp } from '../support/auth';

const fake = 'http://127.0.0.1:3101';

async function axe(page: Page) {
  const violations = (
    await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
  ).violations.map((v) => `${v.id}: ${v.help}`);
  expect(violations).toEqual([]);
}

/** Signs up with an address at `domain` and verifies it. */
async function member(page: Page, domain: string) {
  const person = newPerson();
  const signed = await signUp(page, { ...person, email: `${person.username}@${domain}` });
  await page.request.post(`${fake}/__fake/verify`, { data: { email: signed.email } });
  await page.reload();
  return signed;
}

const uniqueDomain = () => `acme${Math.random().toString(36).slice(2, 8)}.in`;

async function openMenu(page: Page, username: string) {
  await page.getByRole('button', { name: `Account: ${username}` }).click();
}

test.describe('contest and company accounts (ACC-1, ACC-2, ACC-5)', () => {
  test('register a company, switch to it from the menu, rename and close it', async ({ page }) => {
    const person = await member(page, uniqueDomain());
    await openMenu(page, person.username);
    await page.getByRole('menuitem', { name: 'New contest or company account' }).click();
    await expect(page).toHaveURL('/organizations/new');
    await axe(page);

    await page.getByRole('radio', { name: /Company account/ }).check();
    await page.getByLabel('Name').fill('Acme Labs');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Acme Labs' })).toBeVisible();
    await expect(page.getByText('Company account', { exact: true })).toBeVisible();
    await expect(page.getByText('Active')).toBeVisible();
    await expect(page.getByText('3 of 3')).toBeVisible();
    await axe(page);

    // Switching back and forth needs no new sign-in (AC-ACC-2.1).
    await page.goto('/');
    await openMenu(page, person.username);
    await page.getByRole('menuitem', { name: 'Acme Labs · Company' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Acme Labs' })).toBeVisible();

    await page.getByLabel('Name').fill('Acme Hiring');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Acme Hiring' })).toBeVisible();

    await page.getByRole('button', { name: 'Close account' }).click();
    const dialog = page.getByRole('dialog', { name: 'Close this account?' });
    await dialog.getByRole('button', { name: 'Close account' }).click();
    await expect(dialog.getByText('Type the account name exactly.')).toBeVisible();
    await dialog.getByRole('textbox').fill('Acme Hiring');
    await dialog.getByRole('button', { name: 'Close account' }).click();
    await expect(page).toHaveURL('/');
    await openMenu(page, person.username);
    await expect(page.getByRole('menuitem', { name: /Acme Hiring/ })).toHaveCount(0);
  });

  test('a personal email cannot open a company account (AC-ACC-1.2)', async ({ page }) => {
    await member(page, 'gmail.com');
    await page.goto('/organizations/new?type=COMPANY');
    await page.getByLabel('Name').fill('Acme');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('Use your work email, not a personal one.')).toBeVisible();
    await axe(page);
  });

  test('a second account for the same domain is refused (AC-ACC-5.1)', async ({ browser }) => {
    const domain = uniqueDomain();
    const first = await (await browser.newContext()).newPage();
    await member(first, domain);
    await first.goto('/organizations/new');
    await first.getByLabel('Name').fill('First club');
    await first.getByRole('button', { name: 'Create account' }).click();
    await expect(first.getByRole('heading', { level: 1, name: 'First club' })).toBeVisible();

    const second = await (await browser.newContext()).newPage();
    await member(second, domain);
    await second.goto('/organizations/new');
    await second.getByLabel('Name').fill('Second club');
    await second.getByRole('button', { name: 'Create account' }).click();
    await expect(
      second.getByRole('alert').getByText(/already has a contest account/),
    ).toBeVisible();
  });

  test('a Gmail club waits, and an admin approves it (AC-ACC-1.3)', async ({ browser }) => {
    const owner = await (await browser.newContext()).newPage();
    await member(owner, 'gmail.com');
    await owner.goto('/organizations/new');
    const club = `Club ${Math.random().toString(36).slice(2, 7)}`;
    await owner.getByLabel('Name').fill(club);
    await owner.getByRole('button', { name: 'Create account' }).click();
    await owner.waitForURL(/\/w\//);
    await expect(owner.getByText('Waiting for approval', { exact: true }).first()).toBeVisible();
    const clubUrl = owner.url();

    const admin = await (await browser.newContext()).newPage();
    const person = await signUp(admin);
    await admin.request.post(`${fake}/__fake/role`, {
      data: { email: person.email, role: 'ADMIN' },
    });
    await admin.goto('/admin/workspaces?status=PENDING');
    await expect(admin.getByRole('link', { name: 'Accounts' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await axe(admin);
    await admin.getByRole('button', { name: `Approve ${club}` }).click();
    const dialog = admin.getByRole('dialog');
    await dialog.getByLabel('Reason').fill('Checked the club page');
    await dialog.getByRole('button', { name: 'Approve' }).click();
    await expect(admin.getByText(`${club} approved`)).toBeVisible();

    await owner.goto(clubUrl);
    await expect(owner.getByText('Active', { exact: true })).toBeVisible();
  });

  test("another person's account is not found", async ({ browser }) => {
    const owner = await (await browser.newContext()).newPage();
    await member(owner, uniqueDomain());
    await owner.goto('/organizations/new');
    await owner.getByLabel('Name').fill('Private club');
    await owner.getByRole('button', { name: 'Create account' }).click();
    await expect(owner.getByRole('heading', { level: 1, name: 'Private club' })).toBeVisible();

    const stranger = await (await browser.newContext()).newPage();
    await signUp(stranger);
    expect((await stranger.goto(owner.url()))?.status()).toBe(404);
  });
});
