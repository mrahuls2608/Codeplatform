import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fakeLinks, newPerson, signIn, signOut, signUp } from '../support/auth';

const newPassword = 'copper-lantern-meadow-77';

const banner = (page: Page) => page.getByRole('region', { name: 'Verify your email' });

test.describe('verify email', () => {
  test('after sign-up a banner asks to verify, and can send a new link', async ({ page }) => {
    const person = await signUp(page);
    await expect(banner(page)).toContainText(`We sent a link to ${person.email}.`);

    const first = (await fakeLinks(page, person.email)).verify;
    await banner(page).getByRole('button', { name: 'Send a new link' }).click();
    await expect(page.getByText('Link sent', { exact: true })).toBeVisible();
    expect((await fakeLinks(page, person.email)).verify).not.toBe(first);
  });

  test('opening the link does nothing until the button is pressed', async ({ page }) => {
    const person = await signUp(page);
    const { verify } = await fakeLinks(page, person.email);

    await page.goto(`/verify-email?token=${verify}`);
    // The page has its own message, so the banner steps aside.
    await expect(banner(page)).toHaveCount(0);
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
    // A scanner that only loads the page leaves the link usable.
    await page.reload();
    await page.getByRole('button', { name: 'Verify email' }).click();

    await expect(page.getByRole('status')).toContainText('Email verified');
    await expect(page.getByRole('status')).toContainText(`${person.email} is verified.`);
    await page.getByRole('link', { name: 'Continue to CodePlatform' }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('button', { name: `Account: ${person.username}` })).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
  });

  test('a used link says so and offers a new one (AC-AUTH-4.2)', async ({ page }) => {
    const person = await signUp(page);
    const { verify } = await fakeLinks(page, person.email);
    // Use the link once, as if from another tab.
    const first = await page.request.post('/api/v1/auth/emails/verify', {
      data: { token: verify },
    });
    expect(first.status()).toBe(200);

    await page.goto(`/verify-email?token=${verify}`);
    await page.getByRole('button', { name: 'Verify email' }).click();
    const alert = page.getByRole('alert').filter({ hasText: 'expired' });
    await expect(alert).toContainText('This link has expired or was already used');
    // Already verified by the first use, so there's nothing more to send.
    await expect(alert).toContainText('Your email is already verified');
  });

  test('an expired link offers a new one, which works', async ({ page }) => {
    const person = await signUp(page);
    await page.goto('/verify-email?token=expired-link');
    await page.getByRole('button', { name: 'Verify email' }).click();
    const alert = page.getByRole('alert').filter({ hasText: 'expired' });
    await expect(alert).toContainText(`Get a new link sent to ${person.email}.`);
    await alert.getByRole('button', { name: 'Send a new link' }).click();
    await expect(page.getByText('Link sent', { exact: true })).toBeVisible();

    const fresh = (await fakeLinks(page, person.email)).verify;
    await page.goto(`/verify-email?token=${fresh}`);
    await page.getByRole('button', { name: 'Verify email' }).click();
    await expect(page.getByRole('status')).toContainText('Email verified');
  });

  test('signed out, a bad link points to sign in and back', async ({ page }) => {
    await page.goto('/verify-email?token=used-up');
    await page.getByRole('button', { name: 'Verify email' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'expired' })).toContainText(
      'Sign in to get a new link.',
    );
    await expect(page.getByRole('link', { name: 'Sign in', exact: true }).last()).toHaveAttribute(
      'href',
      '/signin?returnTo=%2Fverify-email',
    );
  });

  test('a link with no token is called incomplete', async ({ page }) => {
    await page.goto('/verify-email');
    await expect(page.getByRole('alert').filter({ hasText: 'incomplete' })).toContainText(
      'This link is incomplete',
    );
    await expect(page.getByRole('button', { name: 'Verify email' })).toHaveCount(0);
  });

  test('signed out, there is no banner', async ({ page }) => {
    await page.goto('/');
    await expect(banner(page)).toHaveCount(0);
  });
});

test.describe('forgot password', () => {
  test('the sign-in page links to it', async ({ page }) => {
    await page.goto('/signin');
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await expect(page).toHaveURL('/forgot-password');
    await expect(page.getByRole('heading', { name: 'Forgot your password?' })).toBeVisible();
  });

  test('an empty form asks for the email', async ({ page }) => {
    await page.goto('/forgot-password');
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByText('Enter your email.')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Email' })).toBeFocused();
  });

  test('known and unknown addresses get the same answer (AC-AUTH-5.1)', async ({ page }) => {
    const person = await signUp(page);
    await signOut(page, person.username);

    const answer = async (email: string) => {
      await page.goto('/forgot-password');
      await page.getByRole('textbox', { name: 'Email' }).fill(email);
      await page.getByRole('button', { name: 'Send reset link' }).click();
      const status = page.getByRole('status').filter({ hasText: 'Check your inbox' });
      await expect(status).toBeVisible();
      return (await status.innerText()).replace(email, '<email>');
    };

    expect(await answer(person.email)).toBe(await answer(newPerson().email));
    expect((await fakeLinks(page, person.email)).reset).toBeTruthy();
  });

  test('"Use a different email" goes back to the form', async ({ page }) => {
    await page.goto('/forgot-password');
    await page.getByRole('textbox', { name: 'Email' }).fill('someone@example.com');
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await page.getByRole('button', { name: 'Use a different email' }).click();
    await expect(page.getByRole('textbox', { name: 'Email' })).toHaveValue('');
  });

  test('too many requests says how long to wait', async ({ page }) => {
    await page.goto('/forgot-password');
    await page.getByRole('textbox', { name: 'Email' }).fill('limited@example.com');
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Too many' })).toContainText(
      'Try again in 13 minutes.',
    );
  });
});

test.describe('reset password', () => {
  test('changes the password and signs out everywhere (AC-AUTH-5.2)', async ({ page, browser }) => {
    const person = await signUp(page);

    // A second device, signed in too.
    const other = await browser.newContext({ baseURL: 'http://127.0.0.1:3100' });
    const otherPage = await other.newPage();
    await signIn(otherPage, person.email);
    await expect(otherPage).toHaveURL('/');

    await page.goto('/forgot-password');
    await page.getByRole('textbox', { name: 'Email' }).fill(person.email);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByRole('status')).toContainText('Check your inbox');
    const { reset } = await fakeLinks(page, person.email);

    await page.goto(`/reset-password?token=${reset}`);
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
    await page.getByLabel('New password').fill('short');
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByText('Use at least 10 characters.')).toBeVisible();
    await expect(page.getByLabel('New password')).toBeFocused();

    await page.getByLabel('New password').fill(newPassword);
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page).toHaveURL('/signin?reset=1');
    await expect(page.getByRole('status')).toContainText('Password changed');
    await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();

    // The other device is signed out too.
    await otherPage.reload();
    await expect(otherPage.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
    await other.close();

    // The old password no longer works; the new one does.
    await signIn(page, person.email);
    await expect(page.getByRole('alert').filter({ hasText: 'wrong' })).toBeVisible();
    await page.getByLabel('Password', { exact: true }).fill(newPassword);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('button', { name: `Account: ${person.username}` })).toBeVisible();
    // A reset proves the address, so there is nothing left to verify.
    await expect(banner(page)).toHaveCount(0);
  });

  test('a used link says so and offers a new one', async ({ page }) => {
    await page.goto('/reset-password?token=used-up');
    await page.getByLabel('New password').fill(newPassword);
    await page.getByRole('button', { name: 'Change password' }).click();
    const alert = page.getByRole('alert').filter({ hasText: 'expired' });
    await expect(alert).toContainText('This link has expired or was already used.');
    await alert.getByRole('link', { name: 'Get a new link' }).click();
    await expect(page).toHaveURL('/forgot-password');
  });

  test('a link with no token is called incomplete', async ({ page }) => {
    await page.goto('/reset-password');
    await expect(page.getByRole('alert').filter({ hasText: 'incomplete' })).toBeVisible();
    await expect(page.getByLabel('New password')).toHaveCount(0);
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
    test(`email pages in ${scheme} have no violations`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });

      await page.goto('/forgot-password');
      expect(await scan(page)).toEqual([]);
      await page.getByRole('button', { name: 'Send reset link' }).click();
      await expect(page.getByText('Enter your email.')).toBeVisible();
      expect(await scan(page)).toEqual([]);
      await page.getByRole('textbox', { name: 'Email' }).fill('someone@example.com');
      await page.getByRole('button', { name: 'Send reset link' }).click();
      await expect(page.getByRole('status')).toContainText('Check your inbox');
      expect(await scan(page)).toEqual([]);

      await page.goto('/reset-password?token=used-up');
      expect(await scan(page)).toEqual([]);
      await page.getByLabel('New password').fill(newPassword);
      await page.getByRole('button', { name: 'Change password' }).click();
      await expect(page.getByText('Get a new link')).toBeVisible();
      expect(await scan(page)).toEqual([]);

      await page.goto('/verify-email?token=used-up');
      expect(await scan(page)).toEqual([]);
      await page.getByRole('button', { name: 'Verify email' }).click();
      await expect(page.getByRole('alert').filter({ hasText: 'expired' })).toBeVisible();
      expect(await scan(page)).toEqual([]);

      await page.goto('/signin?reset=1');
      expect(await scan(page)).toEqual([]);

      await signUp(page);
      await expect(banner(page)).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });
  }
});
