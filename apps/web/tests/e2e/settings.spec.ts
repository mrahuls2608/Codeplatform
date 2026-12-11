import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { newPerson, password, signIn, signUp } from '../support/auth';

const fake = 'http://127.0.0.1:3101';

async function openSettings(page: Page, username: string) {
  await page.getByRole('button', { name: `Account: ${username}` }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
}

test('signed-out people are sent to sign in, then come back', async ({ page }) => {
  await page.goto('/settings');
  await expect(page).toHaveURL('/signin?returnTo=%2Fsettings');
});

test('changes the username and time zone', async ({ page }) => {
  const person = await signUp(page);
  await openSettings(page, person.username);

  const renamed = newPerson().username;
  const profile = page.getByRole('region', { name: 'Profile' });
  await profile.getByLabel('Username').fill(renamed);
  await profile.getByLabel('Time zone').selectOption('Europe/London');
  await profile.getByRole('button', { name: 'Save profile' }).click();

  await expect(page.getByText('Profile saved', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: `Account: ${renamed}` })).toBeVisible();
  await page.reload();
  await expect(profile.getByLabel('Time zone')).toHaveValue('Europe/London');
});

test('a taken username is explained next to the field', async ({ page, browser }) => {
  const other = await signUp(await (await browser.newContext()).newPage());
  const person = await signUp(page);
  await openSettings(page, person.username);
  const profile = page.getByRole('region', { name: 'Profile' });
  await profile.getByLabel('Username').fill(other.username);
  await profile.getByRole('button', { name: 'Save profile' }).click();
  await expect(profile.getByText('This username is taken. Try another.')).toBeVisible();
});

test('adds an email, verifies it, makes it the main one and removes the old one', async ({
  page,
}) => {
  const person = await signUp(page);
  await openSettings(page, person.username);
  const emails = page.getByRole('region', { name: 'Emails' });
  const extra = newPerson().email;

  await emails.getByLabel(/Add an email/).fill(extra);
  await emails.getByRole('button', { name: 'Add email' }).click();
  await expect(emails.getByRole('listitem').filter({ hasText: extra })).toContainText(
    'Not verified',
  );

  await page.request.post(`${fake}/__fake/verify`, { data: { email: extra } });
  await page.reload();
  await emails.getByRole('button', { name: `Make ${extra} your main email` }).click();
  await expect(page.getByText('Main email changed', { exact: true })).toBeVisible();
  await expect(emails.getByRole('listitem').first()).toContainText(extra);
  await expect(emails.getByRole('listitem').first()).toContainText('Main');

  await emails.getByRole('button', { name: `Remove ${person.email}` }).click();
  await expect(emails.getByRole('listitem')).toHaveCount(1);
});

test('changes the password after checking the current one', async ({ page }) => {
  const person = await signUp(page);
  await openSettings(page, person.username);
  const section = page.getByRole('region', { name: 'Password' });

  await section.getByLabel('Current password').fill('not-my-password');
  await section.getByLabel('New password').fill('copper-kettle-meadow-77');
  await section.getByRole('button', { name: 'Change password' }).click();
  await expect(section.getByText('This password is wrong.')).toBeVisible();

  await section.getByLabel('Current password').fill(password);
  await section.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Password changed', { exact: true })).toBeVisible();
  await expect(section.getByLabel('Current password')).toHaveValue('');
});

test('deletes the account after the username and password are confirmed (AUTH-6)', async ({
  page,
}) => {
  const person = await signUp(page);
  await openSettings(page, person.username);
  await page.getByRole('button', { name: 'Delete account…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete your account?' });

  await dialog.getByLabel(`Type ${person.username} to confirm`).fill('someone-else');
  await dialog.getByLabel('Password').fill(password);
  await dialog.getByRole('button', { name: 'Delete account' }).click();
  await expect(dialog.getByText('Type your username exactly to confirm.')).toBeVisible();

  await dialog.getByLabel(`Type ${person.username} to confirm`).fill(person.username);
  await dialog.getByRole('button', { name: 'Delete account' }).click();

  await expect(page).toHaveURL('/?deleted=1');
  await expect(
    page.getByRole('status').filter({ hasText: 'Your account was deleted' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();

  await signIn(page, person.email);
  await expect(page.getByRole('alert').filter({ hasText: /wrong/ })).toBeVisible();
});

test('"Keep account" closes the dialog and changes nothing', async ({ page }) => {
  const person = await signUp(page);
  await openSettings(page, person.username);
  await page.getByRole('button', { name: 'Delete account…' }).click();
  await page.getByRole('button', { name: 'Keep account' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Delete account…' })).toBeFocused();
});

test.describe('accessibility', () => {
  const scan = async (page: Page) =>
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()
    ).violations.map((v) => `${v.id}: ${v.help}`);

  for (const scheme of ['light', 'dark'] as const) {
    test(`settings and the delete dialog in ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await signUp(page);
      await page.goto('/settings');
      expect(await scan(page)).toEqual([]);
      await page.getByRole('button', { name: 'Delete account…' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Delete account' }).click();
      await expect(
        page
          .getByRole('dialog')
          .getByText(/Type your username/)
          .last(),
      ).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });
  }
});
