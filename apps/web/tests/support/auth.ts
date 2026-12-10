import { expect, type Page } from '@playwright/test';

export const password = 'violet-tram-harbour-42';

/** A username and email no other test uses. */
export function newPerson() {
  const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.slice(-10);
  return { username: `u${tag}`, email: `u${tag}@example.com` };
}

/** Fills and sends the sign-up form, the way a person does. */
export async function signUp(page: Page, person = newPerson(), path = '/signup') {
  await page.goto(path);
  await page.getByLabel('Username').fill(person.username);
  await page.getByRole('textbox', { name: 'Email' }).fill(person.email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('button', { name: `Account: ${person.username}` })).toBeVisible();
  return person;
}

export async function signIn(page: Page, email: string, path = '/signin') {
  await page.goto(path);
  await page.getByRole('textbox', { name: 'Email' }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

export async function signOut(page: Page, username: string) {
  await page.getByRole('button', { name: `Account: ${username}` }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
}

/**
 * The newest verify and reset tokens the fake API made for an address, in
 * place of reading the email (tests/support/fake-api.ts).
 */
export async function fakeLinks(page: Page, email: string) {
  const response = await page.request.get(
    `http://127.0.0.1:3101/__fake/links?email=${encodeURIComponent(email)}`,
  );
  return (await response.json()) as { verify?: string; reset?: string };
}
