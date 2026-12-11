import { expect, test } from '@playwright/test';
import { newPerson, password, signIn, signOut, signUp } from '../support/auth';

/**
 * One journey through the real API and PostgreSQL. The detailed cases run
 * against the fake API in tests/e2e/auth.spec.ts.
 *
 * The API allows 5 sign-up requests an hour from one address. This file
 * makes 4 and email-links.spec.ts 1, so run them against a fresh database
 * (CI does).
 */
test('sign up, sign out and sign in again through the real API', async ({ page }) => {
  const person = await signUp(page);
  await expect(page).toHaveURL('/');

  const cookie = (await page.context().cookies()).find((c) => c.name === '__Host-session');
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/' });
  expect(cookie?.value).toMatch(/^[A-Za-z0-9_-]{43}$/);

  // The server-rendered top bar reads the session from the API.
  expect(await (await page.request.get('/')).text()).toContain(`Account: ${person.username}`);

  await signOut(page, person.username);
  // The old token no longer works anywhere.
  const me = await page.request.get('/api/v1/auth/me', {
    headers: { Cookie: `__Host-session=${cookie?.value}` },
  });
  expect(me.status()).toBe(401);

  await signIn(page, person.email, '/signin?returnTo=%2Fsignup');
  // /signup isn't a place to return to, so the person lands at home.
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('button', { name: `Account: ${person.username}` })).toBeVisible();

  // Settings: rename, then delete the account (AUTH-6). The API keeps the row
  // as deleted-…, so the old email can't sign in any more.
  await page.goto('/settings');
  const renamed = newPerson().username;
  await page.getByRole('region', { name: 'Profile' }).getByLabel('Username').fill(renamed);
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByRole('button', { name: `Account: ${renamed}` })).toBeVisible();

  await page.getByRole('button', { name: 'Delete account…' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(`Type ${renamed} to confirm`).fill(renamed);
  await dialog.getByLabel('Password').fill(password);
  await dialog.getByRole('button', { name: 'Delete account' }).click();
  await expect(page).toHaveURL('/?deleted=1');
  const profile = await page.request.get(`/api/v1/users/${renamed}`);
  expect(profile.status()).toBe(404);
  const login = await page.request.post('/api/v1/auth/login', {
    data: { email: person.email, password },
    headers: { Origin: 'http://127.0.0.1:3100' },
  });
  expect(login.status()).toBe(401);
});

test('the real API rules reach the form', async ({ page }) => {
  const first = await signUp(page);
  await page.context().clearCookies();

  await page.goto('/signup');
  await page.getByLabel('Username').fill(first.username.toUpperCase());
  await page.getByRole('textbox', { name: 'Email' }).fill(newPerson().email);
  await page.getByLabel('Password', { exact: true }).fill('Password123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('This password is too common. Choose another.')).toBeVisible();

  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('This username is taken. Try another.')).toBeVisible();
});

test('writes from another site are refused by the API', async ({ request }) => {
  const response = await request.post('/api/v1/auth/login', {
    headers: { Origin: 'https://evil.example' },
    data: { email: 'someone@example.com', password },
  });
  expect(response.status()).toBe(403);
  const body = (await response.json()) as { error: { code: string } };
  expect(body.error.code).toBe('BAD_ORIGIN');
});
