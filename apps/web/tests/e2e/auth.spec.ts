import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { newPerson, password, signIn, signOut, signUp } from '../support/auth';

test.describe('top bar', () => {
  test('signed out, it offers Sign in and Sign up that come back to this page', async ({
    page,
  }) => {
    await page.goto('/design/components');
    const account = page.getByRole('navigation', { name: 'Account' });
    await expect(account.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/signin?returnTo=%2Fdesign%2Fcomponents',
    );
    await expect(account.getByRole('link', { name: 'Sign up' })).toHaveAttribute(
      'href',
      '/signup?returnTo=%2Fdesign%2Fcomponents',
    );
  });

  test('signed in, it shows the account menu on the first paint', async ({ page }) => {
    const person = await signUp(page);
    // A fresh load renders the menu on the server, with no "Sign in" flash.
    const response = await page.request.get('/');
    expect(await response.text()).toContain(`Account: ${person.username}`);
  });

  test('the account menu works with the keyboard and signs out', async ({ page }) => {
    const person = await signUp(page);
    const trigger = page.getByRole('button', { name: `Account: ${person.username}` });
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(page.getByText(`Personal · ${person.username}`)).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'My questions' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Settings' })).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(page.getByText('Signed out', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
    expect((await page.context().cookies()).some((c) => c.name === '__Host-session')).toBe(false);
  });
});

test.describe('sign up', () => {
  test('creates the account and goes home signed in', async ({ page }) => {
    await signUp(page);
    await expect(page).toHaveURL('/');
    const cookie = (await page.context().cookies()).find((c) => c.name === '__Host-session');
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/' });
  });

  test('an empty form shows every problem and focuses the first', async ({ page }) => {
    await page.goto('/signup');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('Choose a username.')).toBeVisible();
    await expect(page.getByText('Enter your email.')).toBeVisible();
    await expect(page.getByText('Choose a password.')).toBeVisible();
    await expect(page.getByLabel('Username')).toBeFocused();
    await expect(page.getByLabel('Username')).toHaveAttribute('aria-invalid', 'true');
  });

  test('checks a field when the person leaves it, and clears the error once fixed', async ({
    page,
  }) => {
    await page.goto('/signup');
    const username = page.getByLabel('Username');
    await username.fill('2x');
    await username.press('Tab');
    const error = page.getByText('Use 3 to 20 letters, digits, hyphens or underscores');
    await expect(error).toBeVisible();
    // The message is tied to the input for screen readers.
    const describedBy = (await username.getAttribute('aria-describedby')) ?? '';
    expect(describedBy.split(' ').length).toBe(2);

    await username.fill('ravi');
    await expect(error).toBeHidden();
  });

  test('clicking the button straight from a bad field still submits the form', async ({ page }) => {
    // The field's error must not push the button away from under the click.
    await page.goto('/signup');
    await page.getByLabel('Username').fill('ravi');
    await page.getByRole('textbox', { name: 'Email' }).fill('ravi@example.com');
    await page.getByLabel('Password', { exact: true }).fill('short');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('Use at least 10 characters.')).toBeVisible();
    await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
  });

  test('tabbing past an empty field stays quiet', async ({ page }) => {
    await page.goto('/signup');
    await page.getByLabel('Username').focus();
    await page.keyboard.press('Tab');
    await expect(page.getByText('Choose a username.')).toBeHidden();
  });

  test('a taken email is shown under Email, keeping what was typed', async ({ page }) => {
    const first = await signUp(page);
    await page.context().clearCookies();

    const second = newPerson();
    await page.goto('/signup');
    await page.getByLabel('Username').fill(second.username);
    await page.getByRole('textbox', { name: 'Email' }).fill(first.email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(
      page.getByText('This email is already registered. Sign in instead.'),
    ).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Email' })).toBeFocused();
    await expect(page.getByLabel('Username')).toHaveValue(second.username);
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue(password);
  });

  test("the API's password rules appear under Password", async ({ page }) => {
    const person = newPerson();
    await page.goto('/signup');
    await page.getByLabel('Username').fill(person.username);
    await page.getByRole('textbox', { name: 'Email' }).fill(person.email);
    await page.getByLabel('Password', { exact: true }).fill('password123');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('This password is too common. Choose another.')).toBeVisible();
    await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
  });

  test('Show reveals the password and hides it again', async ({ page }) => {
    await page.goto('/signup');
    const input = page.getByLabel('Password', { exact: true });
    const toggle = page.getByRole('button', { name: 'Show password' });
    await input.fill('secret-value-1');
    await expect(input).toHaveAttribute('type', 'password');
    await toggle.click();
    await expect(input).toHaveAttribute('type', 'text');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await toggle.click();
    await expect(input).toHaveAttribute('type', 'password');
  });
});

test.describe('sign in', () => {
  test('signs in and returns to the page the person came from', async ({ page }) => {
    const person = await signUp(page);
    await signOut(page, person.username);

    await signIn(page, person.email, '/signin?returnTo=%2Fdesign%2Fcomponents%3Ftab%3D1');
    await expect(page).toHaveURL('/design/components?tab=1');
  });

  test('a returnTo for another site goes home instead', async ({ page }) => {
    const person = await signUp(page);
    await signOut(page, person.username);
    await signIn(page, person.email, '/signin?returnTo=%2F%2Fevil.example%2F');
    await expect(page).toHaveURL('/');
  });

  test('a wrong password says so, clears it and focuses it', async ({ page }) => {
    const person = await signUp(page);
    await signOut(page, person.username);

    await page.goto('/signin');
    await page.getByRole('textbox', { name: 'Email' }).fill(person.email);
    await page.getByLabel('Password', { exact: true }).fill('wrong-password-1');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.locator('form').getByRole('alert')).toContainText(
      'The email or password is wrong.',
    );
    await expect(page.getByRole('textbox', { name: 'Email' })).toHaveValue(person.email);
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
    await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
  });

  test('too many attempts says how long to wait', async ({ page }) => {
    await page.goto('/signin');
    await page.getByRole('textbox', { name: 'Email' }).fill('limited@example.com');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    // Scoped to the form: Next.js has its own route announcer with role=alert.
    const alert = page.locator('form').getByRole('alert');
    await expect(alert).toContainText('Too many attempts');
    await expect(alert).toContainText('Try again in 13 minutes.');
  });

  test('signed-in people skip the forms', async ({ page }) => {
    await signUp(page);
    await page.goto('/signin?returnTo=%2Fdesign');
    await expect(page).toHaveURL('/design');
    await page.goto('/signup');
    await expect(page).toHaveURL('/');
  });

  test('the links between the two pages keep returnTo', async ({ page }) => {
    await page.goto('/signin?returnTo=%2Fdesign');
    await expect(page.getByRole('link', { name: 'Create an account' })).toHaveAttribute(
      'href',
      '/signup?returnTo=%2Fdesign',
    );
  });
});

test.describe('accessibility', () => {
  for (const scheme of ['light', 'dark'] as const) {
    for (const path of ['/signin', '/signup'] as const) {
      test(`${path} in ${scheme}, empty and with errors, has no violations`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto(path);
        const scan = async () =>
          (
            await new AxeBuilder({ page })
              .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
              .analyze()
          ).violations.map((v) => `${v.id}: ${v.help}`);
        expect(await scan()).toEqual([]);

        await page
          .getByRole('button', { name: path === '/signin' ? 'Sign in' : 'Create account' })
          .click();
        await expect(page.getByRole('textbox', { name: 'Email' })).toHaveAttribute(
          'aria-invalid',
          'true',
        );
        expect(await scan()).toEqual([]);
      });
    }
  }
});
