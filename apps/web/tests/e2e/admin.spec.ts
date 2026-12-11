import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { newPerson, signUp } from '../support/auth';

/** Sets a role the way the set-role command does on a real server. */
async function setRole(page: Page, email: string, role: 'USER' | 'REVIEWER' | 'ADMIN') {
  const response = await page.request.post('http://127.0.0.1:3101/__fake/role', {
    data: { email, role },
  });
  expect(response.ok()).toBe(true);
}

/** A signed-in admin in a fresh browser page. */
async function admin(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  const person = await signUp(page);
  await setRole(page, person.email, 'ADMIN');
  await page.reload();
  return { page, person };
}

async function findPerson(page: Page, username: string) {
  await page.goto('/admin/users');
  await page.getByRole('searchbox', { name: 'Username or email' }).fill(username);
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page).toHaveURL(new RegExp(`q=${username}`));
  return page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: username }) });
}

test.describe('who sees the admin pages', () => {
  test('anyone else gets "not found", and no Admin menu item', async ({ page }) => {
    const person = await signUp(page);
    const response = await page.goto('/admin/users');
    expect(response?.status()).toBe(404);

    await page.goto('/');
    await page.getByRole('button', { name: `Account: ${person.username}` }).click();
    await expect(page.getByRole('menuitem', { name: 'Admin' })).toHaveCount(0);
  });

  test('admins reach them from the account menu', async ({ browser }) => {
    const { page, person } = await admin(browser);
    await page.goto('/');
    await page.getByRole('button', { name: `Account: ${person.username}` }).click();
    await page.getByRole('menuitem', { name: 'Admin' }).click();
    await expect(page).toHaveURL('/admin/users');
    await expect(page.getByRole('link', { name: 'People' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});

test.describe('managing a person (ADMIN-2, ADMIN-5)', () => {
  test('a ban is saved with its reason, shown in the list and in the audit log', async ({
    browser,
    page: targetPage,
  }) => {
    const target = await signUp(targetPage);
    const { page } = await admin(browser);

    const row = await findPerson(page, target.username);
    await expect(row.getByText('Active')).toBeVisible();
    await row.getByRole('button', { name: `Manage ${target.username}` }).click();

    const dialog = page.getByRole('dialog', { name: `Manage ${target.username}` });
    await dialog.getByRole('checkbox', { name: /Banned/ }).check();
    await dialog.getByLabel('Reason').fill('Posted spam in chat');
    await dialog.getByRole('button', { name: 'Ban and save' }).click();

    await expect(dialog).toBeHidden();
    await expect(
      page.getByText(`Saved changes to ${target.username}`, { exact: true }),
    ).toBeVisible();
    await expect(row.getByText('Banned')).toBeVisible();

    // Their next page load is signed out (AC-ADMIN-2.1).
    await targetPage.reload();
    await expect(targetPage.getByRole('link', { name: 'Sign in' })).toBeVisible();

    await row.getByRole('link', { name: `History of ${target.username}` }).click();
    await expect(page).toHaveURL(/\/admin\/audit-log\?targetId=/);
    const entry = page.getByRole('listitem').first();
    await expect(entry).toContainText('Banned');
    await expect(entry).toContainText(target.username);
    await expect(entry).toContainText('“Posted spam in chat”');
  });

  test('needs a reason, and keeps the choices while it is missing', async ({ browser }) => {
    const target = newPerson();
    const { page } = await admin(browser);
    const other = await (await browser.newContext()).newPage();
    await signUp(other, target);

    const row = await findPerson(page, target.username);
    await row.getByRole('button', { name: `Manage ${target.username}` }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Role').selectOption('REVIEWER');
    await dialog.getByRole('button', { name: 'Save changes' }).click();

    await expect(dialog.getByText('Say why, for the audit log.')).toBeVisible();
    await expect(dialog.getByLabel('Reason')).toBeFocused();
    await expect(dialog.getByLabel('Role')).toHaveValue('REVIEWER');

    await dialog.getByLabel('Reason').fill('Joined the question team');
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog).toBeHidden();
    await expect(row.getByText('Reviewer')).toBeVisible();
  });

  test('saying nothing changed instead of sending an empty change', async ({ browser }) => {
    const { page, person } = await admin(browser);
    const row = await findPerson(page, person.username);
    await row.getByRole('button', { name: `Manage ${person.username}` }).click();
    const dialog = page.getByRole('dialog');
    // You can't ban yourself, so the box is off.
    await expect(dialog.getByRole('checkbox', { name: /Banned/ })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Nothing has changed yet.');
  });

  test('a refusal from the API is shown in the dialog', async ({ browser }) => {
    const { page } = await admin(browser);
    const { person: other } = await admin(browser);
    const row = await findPerson(page, other.username);
    await row.getByRole('button', { name: `Manage ${other.username}` }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Banned/ }).check();
    await dialog.getByLabel('Reason').fill('Testing');
    await dialog.getByRole('button', { name: 'Ban and save' }).click();
    await expect(dialog.getByRole('alert')).toContainText(
      'Remove their admin role before banning them.',
    );
  });

  test('mutes for a day', async ({ browser }) => {
    const target = newPerson();
    await signUp(await (await browser.newContext()).newPage(), target);
    const { page } = await admin(browser);
    const row = await findPerson(page, target.username);
    await row.getByRole('button', { name: `Manage ${target.username}` }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Chat mute').selectOption('1d');
    await dialog.getByLabel('Reason').fill('Rude in chat');
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(row.getByText(/Muted until/)).toBeVisible();
  });
});

test.describe('accessibility', () => {
  const scan = async (page: Page) =>
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()
    ).violations.map((v) => `${v.id}: ${v.help}`);

  for (const scheme of ['light', 'dark'] as const) {
    test(`people, the dialog and the audit log in ${scheme}`, async ({ browser }) => {
      const { page, person } = await admin(browser);
      await page.emulateMedia({ colorScheme: scheme });
      const row = await findPerson(page, person.username);
      expect(await scan(page)).toEqual([]);

      await row.getByRole('button', { name: `Manage ${person.username}` }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
      expect(await scan(page)).toEqual([]);
      await page.keyboard.press('Escape');

      await page.goto('/admin/audit-log');
      expect(await scan(page)).toEqual([]);
    });
  }
});
