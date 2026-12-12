import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '../support/test';
import { fakeLinks, newPerson, ready, signOut, signUp } from '../support/auth';

/** What the fake Google or GitHub will say when the button is pressed. */
async function provider(
  page: Page,
  profile: { id?: string; email?: string; verified?: boolean; cancel?: boolean },
) {
  await page.context().addCookies([
    {
      name: 'fake-oauth',
      value: encodeURIComponent(JSON.stringify(profile)),
      // The site's own address: plain HTTP, or HTTPS in the nightly WebKit run.
      url: test.info().project.use.baseURL ?? 'http://127.0.0.1:3100',
    },
  ]);
}

const id = () => `id-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

test.describe('buttons', () => {
  test('sign-in and sign-up offer Google and GitHub, keeping returnTo', async ({ page }) => {
    for (const path of ['/signin?returnTo=%2Fdesign', '/signup?returnTo=%2Fdesign']) {
      await page.goto(path);
      await expect(page.getByRole('link', { name: 'Continue with Google' })).toHaveAttribute(
        'href',
        '/api/v1/auth/oauth/google?returnTo=%2Fdesign',
      );
      await expect(page.getByRole('link', { name: 'Continue with GitHub' })).toHaveAttribute(
        'href',
        '/api/v1/auth/oauth/github?returnTo=%2Fdesign',
      );
    }
  });
});

test.describe('a new person (AC-AUTH-2.1)', () => {
  test('chooses a username and comes back signed in, email verified', async ({ page }) => {
    const person = newPerson();
    await provider(page, { id: id(), email: person.email });
    await page.goto('/signin?returnTo=%2Fdesign');
    await page.getByRole('link', { name: 'Continue with Google' }).click();

    await expect(page).toHaveURL('/signup/finish');
    await expect(page.getByText(`Signing up with Google as ${person.email}`)).toBeVisible();
    const username = page.getByLabel('Username');
    // The suggestion comes from the email.
    await expect(username).toHaveValue(person.username);
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page).toHaveURL('/design');
    await expect(page.getByRole('button', { name: `Account: ${person.username}` })).toBeVisible();
    // Google verified the email, so there is nothing to verify here.
    await expect(page.getByRole('region', { name: 'Verify your email' })).toHaveCount(0);
  });

  test('a taken username can be changed', async ({ page }) => {
    const taken = await signUp(page);
    await signOut(page, taken.username);

    await provider(page, { id: id(), email: newPerson().email });
    await page.goto('/signup');
    await page.getByRole('link', { name: 'Continue with GitHub' }).click();
    await expect(page.getByText('Signing up with GitHub as')).toBeVisible();
    // Typed before the page is live, the name would be replaced by the suggestion.
    await ready(page);
    await page.getByLabel('Username').fill(taken.username);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('This username is taken. Try another.')).toBeVisible();
    await expect(page.getByLabel('Username')).toBeFocused();

    const fresh = newPerson().username;
    await page.getByLabel('Username').fill(fresh);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('button', { name: `Account: ${fresh}` })).toBeVisible();
  });

  test('without a pending sign-in the page says it expired', async ({ page }) => {
    await page.goto('/signup/finish');
    const alert = page.getByRole('alert').filter({ hasText: 'expired' });
    await expect(alert).toContainText('This sign-in has expired');
    await expect(alert.getByRole('link', { name: 'Go to sign in' })).toHaveAttribute(
      'href',
      '/signin',
    );
  });
});

test.describe('coming back', () => {
  test('a connected person is signed in straight away', async ({ page }) => {
    const person = newPerson();
    const profile = { id: id(), email: person.email };
    await provider(page, profile);
    await page.goto('/signin');
    await page.getByRole('link', { name: 'Continue with Google' }).click();
    await page.getByRole('button', { name: 'Create account' }).click();
    await signOut(page, person.username);

    await page.goto('/signin?returnTo=%2Fdesign%2Fcomponents');
    await page.getByRole('link', { name: 'Continue with Google' }).click();
    await expect(page).toHaveURL('/design/components');
    await expect(page.getByRole('button', { name: `Account: ${person.username}` })).toBeVisible();
  });

  test('a verified password account is signed in with the same email (AC-AUTH-2.2)', async ({
    page,
  }) => {
    const person = await signUp(page);
    const { verify } = await fakeLinks(page, person.email);
    await page.request.post('/api/v1/auth/emails/verify', { data: { token: verify } });
    await signOut(page, person.username);

    await provider(page, { id: id(), email: person.email });
    await page.goto('/signin');
    await page.getByRole('link', { name: 'Continue with GitHub' }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('button', { name: `Account: ${person.username}` })).toBeVisible();
  });
});

test.describe('refusals are explained on the sign-in page', () => {
  test('an unverified account with the same email', async ({ page }) => {
    const person = await signUp(page);
    await signOut(page, person.username);
    await provider(page, { id: id(), email: person.email });
    await page.goto('/signin');
    await page.getByRole('link', { name: 'Continue with Google' }).click();

    const alert = page.getByRole('alert').filter({ hasText: 'already uses' });
    await expect(alert).toContainText('An account already uses this email');
    await expect(alert).toContainText('Sign in with your password and verify your email.');
    await expect(page.getByRole('button', { name: /^Account:/ })).toHaveCount(0);
  });

  test('pressing Cancel at GitHub', async ({ page }) => {
    await provider(page, { cancel: true });
    await page.goto('/signin');
    await page.getByRole('link', { name: 'Continue with GitHub' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'cancelled' })).toContainText(
      'Sign-in with GitHub was cancelled',
    );
  });

  test('no verified email at Google', async ({ page }) => {
    await provider(page, { id: id(), email: newPerson().email, verified: false });
    await page.goto('/signin');
    await page.getByRole('link', { name: 'Continue with Google' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'verified' })).toContainText(
      "Google didn't share a verified email",
    );
  });

  test('an unknown reason shows nothing', async ({ page }) => {
    await page.goto('/signin?error=made-up');
    await expect(page.getByRole('alert').filter({ hasText: /\w/ })).toHaveCount(0);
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
    test(`buttons, refusals and the username step in ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/signup');
      expect(await scan(page)).toEqual([]);
      await page.goto('/signin?error=email-in-use&provider=google');
      expect(await scan(page)).toEqual([]);
      await page.goto('/signup/finish');
      expect(await scan(page)).toEqual([]);

      await provider(page, { id: id(), email: newPerson().email });
      await page.goto('/signin');
      await page.getByRole('link', { name: 'Continue with Google' }).click();
      await expect(page.getByLabel('Username')).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });
  }
});
