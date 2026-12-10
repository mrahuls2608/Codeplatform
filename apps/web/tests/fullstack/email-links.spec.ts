import { expect, test } from '@playwright/test';
import { signIn, signOut, signUp } from '../support/auth';
import { linkFromEmail } from '../support/mailpit';

/**
 * The email journeys through the real API, its SMTP sending and Mailpit.
 * The detailed cases run against the fake API in tests/e2e/email-links.spec.ts.
 */
test('verify the email from the sign-up email, then reset the password', async ({ page }) => {
  const person = await signUp(page);
  const banner = page.getByRole('region', { name: 'Verify your email' });
  await expect(banner).toBeVisible();

  // Verify with the link from the real email.
  const verify = await linkFromEmail(person.email, /confirm/i);
  expect(verify).toMatch(/^\/verify-email\?token=/);
  await page.goto(verify);
  await page.getByRole('button', { name: 'Verify email' }).click();
  await expect(page.getByRole('status')).toContainText(`${person.email} is verified.`);
  await page.goto('/');
  await expect(banner).toHaveCount(0);

  // Forget the password, and reset it with the link from the real email.
  await signOut(page, person.username);
  await page.goto('/forgot-password');
  await page.getByRole('textbox', { name: 'Email' }).fill(person.email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('status')).toContainText('Check your inbox');

  const reset = await linkFromEmail(person.email, /reset/i);
  expect(reset).toMatch(/^\/reset-password\?token=/);
  await page.goto(reset);
  const newPassword = 'copper-lantern-meadow-77';
  await page.getByLabel('New password').fill(newPassword);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page).toHaveURL('/signin?reset=1');

  // The old password is gone; the new one works.
  await signIn(page, person.email);
  await expect(page.getByRole('alert').filter({ hasText: 'wrong' })).toBeVisible();
  await page.getByLabel('Password', { exact: true }).fill(newPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: `Account: ${person.username}` })).toBeVisible();

  // The link works once.
  await page.goto(reset);
  await page.getByLabel('New password').fill('another-long-password-9');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'expired' })).toBeVisible();
});
