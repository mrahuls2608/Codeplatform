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

/** A verified person with a fresh contest (or company) account; returns its id. */
async function account(page: Page, type: 'CONTEST' | 'COMPANY') {
  const person = newPerson();
  const domain = `club${Math.random().toString(36).slice(2, 8)}.in`;
  await signUp(page, { ...person, email: `${person.username}@${domain}` });
  await page.request.post(`${fake}/__fake/verify`, {
    data: { email: `${person.username}@${domain}` },
  });
  await page.goto(`/organizations/new?type=${type}`);
  await page.getByLabel('Name').fill(type === 'CONTEST' ? 'Byte Club' : 'Acme Labs');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
  return page.url().split('/w/')[1]!;
}

async function question(page: Page, workspaceId: string, title: string, ready = true) {
  await page.request.post(`${fake}/__fake/account-question`, {
    data: { workspaceId, title, ready },
  });
}

test.describe('contest drafts (CON-1 to CON-4, BILL-1)', () => {
  test('start a draft, add questions, pass the checks and publish for free', async ({ page }) => {
    const wid = await account(page, 'CONTEST');
    await question(page, wid, 'Two sums');
    await question(page, wid, 'Longest run');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Contests' })).toBeVisible();
    await expect(page.getByText('No contests yet.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Two sums' })).toBeVisible();
    // Contests use coding questions only, so there is no kind to choose.
    await expect(page.getByLabel('Kind')).toHaveCount(0);
    await axe(page);

    const events = page.getByRole('region', { name: 'Contests' });
    await events.getByLabel('Title').fill('Winter cup');
    await events.getByRole('button', { name: 'Start a contest' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Winter cup' })).toBeVisible();
    await expect(page.getByText('Draft', { exact: true })).toBeVisible();
    await expect(
      page.getByText('Free: this uses one of your free contests (3 left).'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Publish' })).toBeDisabled();
    await axe(page);

    await page.getByRole('button', { name: '+ Two sums' }).click();
    await page.getByRole('button', { name: '+ Longest run' }).click();
    await page.getByRole('button', { name: 'Move Longest run up' }).click();
    await page.getByLabel('Points for Two sums').fill('250');
    await page.getByRole('button', { name: 'Save questions' }).click();
    await expect(page.getByText('Questions saved').first()).toBeVisible();
    const order = page.getByRole('region', { name: 'Questions' }).getByRole('listitem');
    await expect(order.first()).toContainText('Longest run');
    await expect(page.getByText('Has at least one question (done)')).toBeAttached();

    await page.getByLabel('Description').fill('Two problems, two hours.');
    await page.getByRole('button', { name: 'Save details' }).click();
    await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible();

    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(page.getByText('Published', { exact: true }).first()).toBeVisible();
    await expect(
      page.getByText('Its details and questions are locked.', { exact: false }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save details' })).toHaveCount(0);

    await page.getByRole('link', { name: '← Byte Club' }).click();
    await expect(page.getByText('2 of 3')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Winter cup' })).toBeVisible();
  });

  test('a question that isn’t ready blocks publishing, and the API says why', async ({ page }) => {
    const wid = await account(page, 'CONTEST');
    await question(page, wid, 'Half done', false);
    await page.reload();
    const events = page.getByRole('region', { name: 'Contests' });
    await events.getByLabel('Title').fill('Spring cup');
    await events.getByRole('button', { name: 'Start a contest' }).click();
    await page.getByRole('button', { name: '+ Half done' }).click();
    await page.getByRole('button', { name: 'Save questions' }).click();
    await expect(page.getByText('Not ready: at least one hidden test')).toBeVisible();
    await expect(page.getByText('Every question is ready (not yet)')).toBeAttached();
    await expect(page.getByRole('button', { name: 'Publish' })).toBeDisabled();
  });

  test('going over the free limits shows the price (BILL-1)', async ({ page }) => {
    const wid = await account(page, 'COMPANY');
    await question(page, wid, 'Arrays warm-up');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Hiring tests' })).toBeVisible();
    const events = page.getByRole('region', { name: 'Hiring tests' });
    await events.getByLabel('Title').fill('Backend screen');
    await events.getByRole('button', { name: 'Start a hiring test' }).click();
    await expect(page.getByLabel('Time for each candidate')).toHaveValue('60');
    await page.getByLabel('Candidates').fill('40');
    await page.getByRole('button', { name: 'Save details' }).click();
    await expect(page.getByText('10 extra people')).toBeVisible();
    await expect(
      page.getByText('Paid hiring tests aren’t open yet.', { exact: false }),
    ).toBeVisible();
    await axe(page);

    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'Delete draft' }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${wid}#events$`));
    await expect(page.getByText('No hiring tests yet.')).toBeVisible();
  });
});

test.describe('after publishing: timing, cancelling and results (CON-5, CON-6, CON-11)', () => {
  async function publishedDraft(page: Page) {
    const wid = await account(page, 'CONTEST');
    await question(page, wid, 'Two sums');
    await page.reload();
    const events = page.getByRole('region', { name: 'Contests' });
    await events.getByLabel('Title').fill('Autumn cup');
    await events.getByRole('button', { name: 'Start a contest' }).click();
    await page.getByRole('button', { name: '+ Two sums' }).click();
    await page.getByRole('button', { name: 'Save questions' }).click();
    await expect(page.getByText('Questions saved').first()).toBeVisible();
    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(page.getByRole('heading', { name: 'Timing' })).toBeVisible();
    return { wid, url: page.url() };
  }

  test('move the end later, then cancel and get the free contest back', async ({ page }) => {
    const { wid } = await publishedDraft(page);
    const end = page.getByLabel('New end');
    const value = await end.inputValue();
    // Shift the typed wall-clock time; arithmetic in UTC keeps it zone-free.
    const shift = (minutes: number) =>
      new Date(Date.parse(`${value}:00Z`) + minutes * 60_000).toISOString().slice(0, 16);
    await end.fill(shift(-60));
    await page.getByRole('button', { name: 'Move the end' }).click();
    await expect(page.getByText('Choose a time after the current end.')).toBeVisible();

    await end.fill(shift(24 * 60));
    await page.getByRole('button', { name: 'Move the end' }).click();
    await expect(page.getByText('End time moved').first()).toBeVisible();
    await axe(page);

    await page.getByRole('button', { name: 'Cancel contest' }).click();
    const dialog = page.getByRole('dialog', { name: 'Cancel this contest?' });
    await expect(dialog.getByText('0 registered people lose their place.')).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel contest' }).click();
    await expect(page.getByText('This contest won’t take place.')).toBeVisible();
    await page.goto(`/w/${wid}`);
    await expect(page.getByText('3 of 3')).toBeVisible();
    await expect(page.getByText('Cancelled', { exact: true })).toBeVisible();
  });

  test('once started: no cancelling, results with a CSV download', async ({ page }) => {
    const { url } = await publishedDraft(page);
    const id = url.split('/events/')[1]!;
    await page.request.post(`${fake}/__fake/shift-event`, {
      data: {
        slug: id.slice(0, 8),
        startsAt: new Date(Date.now() - 60_000).toISOString(),
        endsAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    });
    await page.request.post(`${fake}/__fake/leaderboard`, {
      data: {
        slug: id.slice(0, 8),
        rows: [
          {
            username: 'ravi',
            solved: 1,
            points: 100,
            penalty: 0,
            lastSolvedSeconds: 300,
            questions: [{ position: 1, solvedSeconds: 300, wrongAttempts: 0, pending: false }],
          },
        ],
      },
    });
    await page.reload();
    await expect(page.getByRole('button', { name: 'Cancel contest' })).toHaveCount(0);
    const results = page.getByRole('region', { name: /Results/ });
    await expect(results.getByText('Provisional · 1 person')).toBeVisible();
    await expect(results.getByRole('row').nth(1)).toContainText('ravi');
    const download = page.waitForEvent('download');
    await results.getByRole('link', { name: 'Download CSV' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^results-[0-9a-f]{8}\.csv$/);
    await axe(page);
  });
});
