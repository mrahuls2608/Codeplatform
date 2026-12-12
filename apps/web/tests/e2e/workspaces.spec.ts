import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '../support/test';
import { newPerson, signUp } from '../support/auth';

const fake = 'http://127.0.0.1:3101';

async function axe(page: Page) {
  // Contrast is measured on what is painted; let fades and slides finish first.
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
    await expect(admin.getByText(`${club} approved`).first()).toBeVisible();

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

  test('hand an account to a new owner: confirm, accept, approve (ACC-6)', async ({ browser }) => {
    const domain = uniqueDomain();
    const owner = await (await browser.newContext()).newPage();
    const ownerPerson = await member(owner, domain);
    await owner.goto('/organizations/new?type=COMPANY');
    await owner.getByLabel('Name').fill('Handover Ltd');
    await owner.getByRole('button', { name: 'Create account' }).click();
    await expect(owner.getByRole('heading', { level: 1, name: 'Handover Ltd' })).toBeVisible();
    const accountUrl = owner.url();
    const workspaceId = accountUrl.split('/').pop()!;

    // Another domain is refused (AC-ACC-6.3).
    await owner.getByLabel("New owner's email").fill('someone@elsewhere.in');
    await owner.getByLabel('Your password').fill('violet-tram-harbour-42');
    await owner.getByRole('button', { name: 'Start transfer' }).click();
    await expect(owner.getByText(`Use an email at ${domain}.`)).toBeVisible();

    const nextPage = await (await browser.newContext()).newPage();
    const next = await member(nextPage, domain);
    await owner.getByLabel("New owner's email").fill(next.email);
    await owner.getByRole('button', { name: 'Start transfer' }).click();
    const steps = owner.getByRole('list', { name: 'Transfer progress' });
    await expect(steps.getByText('Registered email confirms, waiting')).toBeVisible();
    await axe(owner);

    const tokens = async () =>
      (await (
        await owner.request.get(`${fake}/__fake/transfer-tokens?workspaceId=${workspaceId}`)
      ).json()) as { confirm?: string; accept?: string };

    await owner.goto(`/transfers/confirm?token=${(await tokens()).confirm}`);
    await axe(owner);
    await owner.getByRole('button', { name: 'Confirm transfer' }).click();
    await expect(owner.getByText('Transfer confirmed')).toBeVisible();

    await nextPage.goto(`/transfers/accept?token=${(await tokens()).accept}`);
    await nextPage.getByRole('button', { name: 'Accept ownership' }).click();
    await expect(nextPage.getByText('Accepted', { exact: true })).toBeVisible();

    const admin = await (await browser.newContext()).newPage();
    const adminPerson = await signUp(admin);
    await admin.request.post(`${fake}/__fake/role`, {
      data: { email: adminPerson.email, role: 'ADMIN' },
    });
    await admin.goto('/admin/transfers');
    await axe(admin);
    await admin.getByRole('button', { name: 'Approve transfer of Handover Ltd' }).click();
    const dialog = admin.getByRole('dialog');
    await dialog.getByLabel('Reason').fill('All three steps done');
    await dialog.getByRole('button', { name: 'Approve' }).click();
    await expect(admin.getByText('Handover Ltd handed over').first()).toBeVisible();

    // The old owner loses access at once; the new one sees it in the switcher (AC-ACC-6.2).
    expect((await owner.goto(accountUrl))?.status()).toBe(404);
    await nextPage.goto('/');
    await openMenu(nextPage, next.username);
    await nextPage.getByRole('menuitem', { name: 'Handover Ltd · Company' }).click();
    await expect(nextPage.getByText('Owner', { exact: true }).first()).toBeVisible();
    expect(ownerPerson.username).not.toBe(next.username);
  });

  test('a used transfer link says so', async ({ page }) => {
    await page.goto('/transfers/confirm?token=nope');
    await page.getByRole('button', { name: 'Confirm transfer' }).click();
    await expect(page.getByText('This link has expired or was already used')).toBeVisible();
    await page.goto('/transfers/accept?token=nope');
    await expect(page.getByText('Sign in to accept')).toBeVisible();
  });
});
