import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '../support/test';
import { newPerson, signUp } from '../support/auth';

const fake = 'http://127.0.0.1:3101';
const hour = 60 * 60 * 1000;

async function axe(page: Page) {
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

async function tokens(page: Page) {
  return (await (await page.request.get(`${fake}/__fake/hiring-tokens`)).json()) as {
    member: { email: string; token: string }[];
    hiring: { email: string; token: string }[];
  };
}

/** A company owner with a published hiring test that opened a minute ago. */
async function openHiringTest(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  const person = newPerson();
  const email = `${person.username}@acme${Math.random().toString(36).slice(2, 8)}.in`;
  await signUp(page, { ...person, email });
  await page.request.post(`${fake}/__fake/verify`, { data: { email } });
  const ws = (await (
    await page.request.post('/api/v1/workspaces', {
      data: { type: 'COMPANY', name: 'Acme Labs', email },
    })
  ).json()) as { id: string };
  const q = await page.request.post(`${fake}/__fake/account-question`, {
    data: { workspaceId: ws.id, title: 'Arrays warm-up' },
  });
  const qid = ((await q.json()) as { id: string }).id;
  const event = (await (
    await page.request.post(`/api/v1/workspaces/${ws.id}/events`, {
      data: {
        title: 'Backend screen',
        startsAt: new Date(Date.now() + hour).toISOString(),
        endsAt: new Date(Date.now() + 3 * hour).toISOString(),
      },
    })
  ).json()) as { id: string; slug: string };
  await page.request.patch(`/api/v1/workspaces/${ws.id}/events/${event.id}`, {
    data: { maxPeople: 10, durationMinutes: 60 },
  });
  await page.request.put(`/api/v1/workspaces/${ws.id}/events/${event.id}/questions`, {
    data: [{ questionId: qid, points: 10 }],
  });
  expect(
    (await page.request.post(`/api/v1/workspaces/${ws.id}/events/${event.id}/publish`)).status(),
  ).toBe(200);
  await page.request.post(`${fake}/__fake/shift-event`, {
    data: {
      slug: event.slug,
      startsAt: new Date(Date.now() - 60_000).toISOString(),
      endsAt: new Date(Date.now() + 2 * hour).toISOString(),
    },
  });
  return { owner: page, wid: ws.id, url: `/w/${ws.id}/events/${event.id}` };
}

test.describe('company team (HIRE-1)', () => {
  test('the owner invites a recruiter, who joins; then changes the role and removes them', async ({
    browser,
    page,
  }) => {
    const { owner, wid } = await openHiringTest(browser);
    await owner.goto(`/w/${wid}`);
    const teamRegion = owner.getByRole('region', { name: 'Team' });
    await expect(teamRegion.getByText('Owner', { exact: true })).toBeVisible();

    await teamRegion.getByRole('button', { name: 'Send invitation' }).click();
    await expect(teamRegion.getByText('Enter their email.')).toBeVisible();

    const mate = newPerson();
    await teamRegion.getByLabel('Email').fill(mate.email);
    await teamRegion.getByLabel('Role', { exact: true }).selectOption('RECRUITER');
    await teamRegion.getByRole('button', { name: 'Send invitation' }).click();
    await expect(teamRegion.getByText('Invited as Recruiter')).toBeVisible();
    await axe(owner);

    // The teammate signs up with the invited address and joins.
    await signUp(page, mate);
    const token = (await tokens(page)).member.find((m) => m.email === mate.email)!.token;
    await page.goto(`/team-invites/accept?token=${token}`);
    await axe(page);
    await page.getByRole('button', { name: 'Join the team' }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${wid}$`));
    await expect(page.getByRole('heading', { name: 'Acme Labs' })).toBeVisible();

    await owner.reload();
    await teamRegion.getByLabel(`Role for ${mate.username}`).selectOption('VIEWER');
    await expect(owner.getByText(`${mate.username} is now a viewer`).first()).toBeVisible();
    await teamRegion.getByRole('button', { name: `Remove ${mate.username}` }).click();
    await expect(owner.getByText(`${mate.username} was removed`).first()).toBeVisible();
    await expect(teamRegion.getByText(mate.email)).toHaveCount(0);
  });
});

test.describe('hiring tests (HIRE-2 to HIRE-7)', () => {
  test('invite, consent, take the test, then rank, read and delete', async ({ browser, page }) => {
    const { owner, url } = await openHiringTest(browser);
    const candidate = newPerson();

    // HIRE-2: check the list first; bad lines are named and not sent.
    await owner.goto(url);
    const invites = owner.getByRole('region', { name: /Candidates invited/ });
    await invites
      .getByLabel('Emails')
      .fill(`${candidate.email}\nnot-an-email\n${candidate.email.toUpperCase()}`);
    await invites.getByRole('button', { name: 'Check the list' }).click();
    await expect(invites.getByText('Not email addresses, so not sent: not-an-email')).toBeVisible();
    await expect(invites.getByText(/Listed more than once/)).toBeVisible();
    await axe(owner);
    await invites.getByRole('button', { name: 'Send 1 invitation' }).click();
    await expect(invites.getByText(candidate.email, { exact: true })).toBeVisible();
    await expect(invites.getByText('Invited', { exact: true })).toBeVisible();

    // HIRE-4: the candidate reads the notice and agrees before anything starts.
    await signUp(page, candidate);
    const token = (await tokens(page)).hiring.find((h) => h.email === candidate.email)!.token;
    await page.goto(`/hiring/${token}`);
    await expect(page.getByRole('heading', { name: 'Backend screen' })).toBeVisible();
    await expect(page.getByText('Acme Labs invited you')).toBeVisible();
    await expect(page.getByText(/switch away from this tab/)).toBeVisible();
    await axe(page);
    await page.getByRole('button', { name: /Start the test/ }).click();
    await expect(page.getByText('Agree to the notice to start.')).toBeVisible();
    await page.getByRole('checkbox', { name: /agree/ }).check();
    await page.getByRole('button', { name: /Start the test/ }).click();
    await expect(page).toHaveURL(/\/hiring\/attempts\/[0-9a-f-]{36}$/);
    // The screen says what it is: a hiring test, not a mock test.
    await expect(page.getByText('Hiring test', { exact: true })).toBeVisible();
    await expect(page.getByText('Mock test', { exact: true })).toHaveCount(0);

    // A paste is recorded as a signal (HIRE-5).
    await page.getByRole('radio', { name: 'O(log n)' }).check();
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData('text/plain', 'x'.repeat(42));
      // Firefox ignores clipboardData passed to the constructor, so set it on the event.
      const event = new ClipboardEvent('paste', { bubbles: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      document.body.dispatchEvent(event);
    });
    await page.getByRole('button', { name: 'Finish' }).click();
    await page
      .getByRole('dialog', { name: 'Finish the test?' })
      .getByRole('button', { name: 'Finish test' })
      .click();
    // HIRE-6: no score for the candidate.
    await expect(page).toHaveURL(/\/hiring\/finished$/);
    await expect(page.getByRole('heading', { name: 'Your test is finished' })).toBeVisible();
    await axe(page);
    await page.goto(`/hiring/${token}`);
    await expect(page.getByText('You’ve taken this test')).toBeVisible();

    // HIRE-5: the company sees the ranked list and the report.
    await owner.reload();
    const results = owner.getByRole('region', { name: 'Results' });
    await expect(results.getByRole('cell', { name: candidate.email })).toBeVisible();
    await expect(results.getByText(/deleted on/)).toBeVisible();
    await axe(owner);
    await results.getByRole('link', { name: candidate.email }).click();
    await expect(owner.getByRole('heading', { name: candidate.email })).toBeVisible();
    await expect(owner.getByText('largest 42 characters')).toBeVisible();
    await expect(owner.getByText('10 / 10 points', { exact: false })).toBeVisible();
    await axe(owner);

    // HIRE-7: the owner deletes the data on request.
    await owner.getByRole('button', { name: 'Delete candidate data' }).click();
    await owner
      .getByRole('dialog', { name: 'Delete this candidate’s data?' })
      .getByRole('button', { name: 'Delete for good' })
      .click();
    await expect(owner).toHaveURL(new RegExp(`${url}$`));
    await expect(owner.getByText(candidate.email, { exact: true })).toHaveCount(0);
  });

  test('someone signed in with another address can’t open the invitation', async ({
    browser,
    page,
  }) => {
    const { owner, url } = await openHiringTest(browser);
    const invited = newPerson();
    await owner.goto(url);
    const invites = owner.getByRole('region', { name: /Candidates invited/ });
    await invites.getByLabel('Emails').fill(invited.email);
    await invites.getByRole('button', { name: 'Check the list' }).click();
    await invites.getByRole('button', { name: 'Send 1 invitation' }).click();
    await expect(invites.getByText(invited.email, { exact: true })).toBeVisible();

    await signUp(page);
    const token = (await tokens(page)).hiring.find((h) => h.email === invited.email)!.token;
    await page.goto(`/hiring/${token}`);
    await expect(
      page.getByRole('heading', { name: 'This link is for someone else' }),
    ).toBeVisible();
    await axe(page);
  });
});
