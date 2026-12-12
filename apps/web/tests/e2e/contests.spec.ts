import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '../support/test';
import { newPerson, signUp } from '../support/auth';

const fake = 'http://127.0.0.1:3101';
const hour = 3_600_000;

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

/** A club publishes a two-question contest starting in an hour; returns its slug. */
async function publishedContest(browser: Browser, maxPeople = 30) {
  const title = `Winter cup ${Math.random().toString(36).slice(2, 7)}`;
  const page = await (await browser.newContext()).newPage();
  const person = newPerson();
  const email = `${person.username}@club${Math.random().toString(36).slice(2, 8)}.in`;
  await signUp(page, { ...person, email });
  await page.request.post(`${fake}/__fake/verify`, { data: { email } });
  const ws = (await (
    await page.request.post('/api/v1/workspaces', {
      data: { type: 'CONTEST', name: 'Byte Club', email },
    })
  ).json()) as { id: string };
  const ids: string[] = [];
  for (const title of ['Two sums', 'Longest run']) {
    const q = await page.request.post(`${fake}/__fake/account-question`, {
      data: { workspaceId: ws.id, title },
    });
    ids.push(((await q.json()) as { id: string }).id);
  }
  const event = (await (
    await page.request.post(`/api/v1/workspaces/${ws.id}/events`, {
      data: {
        title,
        startsAt: new Date(Date.now() + hour).toISOString(),
        endsAt: new Date(Date.now() + 3 * hour).toISOString(),
      },
    })
  ).json()) as { id: string; slug: string };
  await page.request.patch(`/api/v1/workspaces/${ws.id}/events/${event.id}`, {
    data: { maxPeople, description: 'Two problems, **two** hours.' },
  });
  await page.request.put(`/api/v1/workspaces/${ws.id}/events/${event.id}/questions`, {
    data: ids.map((questionId) => ({ questionId, points: 100 })),
  });
  const published = await page.request.post(
    `/api/v1/workspaces/${ws.id}/events/${event.id}/publish`,
  );
  expect(published.status()).toBe(200);
  return { slug: event.slug, title, organizer: page };
}

/** Moves the contest so it started a minute ago. */
async function start(page: Page, slug: string) {
  await page.request.post(`${fake}/__fake/shift-event`, {
    data: {
      slug,
      startsAt: new Date(Date.now() - 60_000).toISOString(),
      endsAt: new Date(Date.now() + hour).toISOString(),
    },
  });
}

test.describe('contests: registration, countdown and opening (CON-7, CON-8, BILL-3)', () => {
  test('a guest sees the contest and is asked to sign in', async ({ page, browser }) => {
    const { slug, title } = await publishedContest(browser);
    await page.goto('/contests');
    await expect(
      page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Contests' }),
    ).toBeVisible();
    const card = page.getByRole('listitem').filter({ hasText: title });
    await expect(card.getByText('30 places left', { exact: false })).toBeVisible();
    await axe(page);
    await card.getByRole('link', { name: title }).click();
    await expect(page).toHaveURL(`/contests/${slug}`);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.getByText('Hosted by Byte Club')).toBeVisible();
    await expect(page.getByText('Starts in')).toBeVisible();
    await expect(page.getByText(/^(00|59):/)).toBeVisible();
    await expect(
      page.getByText('2 questions open at the start, for registered people.'),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Sign in to register' }).click();
    await expect(page).toHaveURL(new RegExp(`/signin\\?returnTo=%2Fcontests%2F${slug}`));
  });

  test('register, withdraw, register again; questions open at the start', async ({
    page,
    browser,
  }) => {
    const { slug } = await publishedContest(browser);
    await signUp(page, newPerson());
    await page.goto(`/contests/${slug}`);
    await page.getByRole('button', { name: 'Register' }).click();
    await expect(page.getByText('You’re registered', { exact: true }).last()).toBeVisible();
    await expect(page.getByText('29 places left')).toBeVisible();
    await axe(page);

    await page.getByRole('button', { name: 'Withdraw' }).click();
    await expect(page.getByText('30 places left')).toBeVisible();
    await page.getByRole('button', { name: 'Register' }).click();
    await expect(page.getByRole('button', { name: 'Withdraw' })).toBeVisible();

    await start(page, slug);
    await page.reload();
    await expect(page.getByText('Live', { exact: true })).toBeVisible();
    await expect(page.getByText('Ends in')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Withdraw' })).toHaveCount(0);
    const questions = page.getByRole('region', { name: 'Questions' }).getByRole('listitem');
    await expect(questions).toHaveCount(2);
    await expect(questions.first()).toContainText('Two sums');
    await expect(questions.first()).toContainText('100 points');
    await axe(page);
  });

  test('the club running it can’t enter, and a full contest says so', async ({ page, browser }) => {
    const { slug, organizer } = await publishedContest(browser, 1);
    await organizer.goto(`/contests/${slug}`);
    await expect(
      organizer.getByText('You help run this contest, so you can’t enter it.'),
    ).toBeVisible();
    await expect(organizer.getByRole('button', { name: 'Register' })).toHaveCount(0);

    const first = await (await browser.newContext()).newPage();
    await signUp(first, newPerson());
    await first.goto(`/contests/${slug}`);
    await first.getByRole('button', { name: 'Register' }).click();
    await expect(first.getByText('Full', { exact: true })).toBeVisible();

    await signUp(page, newPerson());
    await page.goto(`/contests/${slug}`);
    await expect(page.getByText('This contest is full.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Register' })).toHaveCount(0);
  });
});

test.describe('contests: coding screen and leaderboard (CON-9, CON-10)', () => {
  test('a registered person opens a question from the contest page', async ({ page, browser }) => {
    const { slug, title } = await publishedContest(browser);
    await signUp(page, newPerson());
    await page.goto(`/contests/${slug}`);
    await page.getByRole('button', { name: 'Register' }).click();
    await expect(page.getByRole('button', { name: 'Withdraw' })).toBeVisible();
    // Before the start the question page sends people back to the contest.
    await page.goto(`/contests/${slug}/1`);
    await expect(page).toHaveURL(`/contests/${slug}`);

    await start(page, slug);
    await page.reload();
    await page.getByRole('link', { name: 'Two sums' }).click();
    await expect(page).toHaveURL(`/contests/${slug}/1`);
    await expect(page.getByRole('heading', { level: 1, name: 'Two sums' })).toBeVisible();
    await expect(page.getByText('100 points')).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Hints' })).toHaveCount(0);
    await page.getByRole('link', { name: `← ${title}` }).click();
    await expect(page).toHaveURL(`/contests/${slug}`);
  });

  test('the leaderboard is provisional, shows your row, then turns final', async ({
    page,
    browser,
  }) => {
    const { slug } = await publishedContest(browser);
    const me = newPerson();
    await signUp(page, me);
    await page.goto(`/contests/${slug}`);
    await page.getByRole('button', { name: 'Register' }).click();
    await expect(page.getByRole('button', { name: 'Withdraw' })).toBeVisible();
    await start(page, slug);
    const cell = (solvedSeconds: number | null, wrongAttempts = 0, pending = false) => ({
      position: 1,
      solvedSeconds,
      wrongAttempts,
      pending,
    });
    const rows = [
      {
        username: 'ravi',
        solved: 1,
        points: 100,
        penalty: 0,
        lastSolvedSeconds: 300,
        questions: [cell(300)],
      },
      {
        username: me.username,
        solved: 0,
        points: 0,
        penalty: 0,
        lastSolvedSeconds: null,
        questions: [cell(null, 1, true)],
      },
    ];
    await page.request.post(`${fake}/__fake/leaderboard`, { data: { slug, rows } });

    await page.goto(`/contests/${slug}`);
    await page.getByRole('link', { name: 'Leaderboard' }).click();
    await expect(page).toHaveURL(`/contests/${slug}/leaderboard`);
    await expect(page.getByText('Provisional', { exact: true })).toBeVisible();
    await expect(page.getByText('1 Submit is still being judged.', { exact: false })).toBeVisible();
    const table = page.getByRole('table');
    await expect(table.getByRole('row').nth(1)).toContainText('ravi');
    await expect(table.getByRole('row').nth(1)).toContainText('5:00');
    const mine = table.getByRole('row').filter({ hasText: '(you)' });
    await expect(mine).toContainText('Judging…');
    await axe(page);

    rows[1]!.questions = [cell(null, 1)];
    await page.request.post(`${fake}/__fake/leaderboard`, { data: { slug, rows } });
    await page.request.post(`${fake}/__fake/shift-event`, {
      data: {
        slug,
        startsAt: new Date(Date.now() - 2 * hour).toISOString(),
        endsAt: new Date(Date.now() - 1000).toISOString(),
      },
    });
    await page.reload();
    await expect(page.getByText('Final', { exact: true })).toBeVisible();
    await expect(page.getByText('2 people ranked.')).toBeVisible();
    await expect(mine).toContainText('1 wrong');
  });
});
