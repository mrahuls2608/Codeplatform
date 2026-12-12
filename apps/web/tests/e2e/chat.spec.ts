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

/** A signed-in person with a verified email, in a fresh browser page. */
async function person(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  const who = await signUp(page);
  await page.request.post(`${fake}/__fake/verify`, { data: { email: who.email } });
  return { page, ...who };
}

async function openChat(page: Page, slug = 'add-two-numbers') {
  await page.goto(`/questions/${slug}`);
  await page.getByRole('tab', { name: 'Chat' }).click();
  await expect(page.getByRole('log', { name: 'Messages' })).toBeVisible();
}

async function say(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Message' }).fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
}

test.describe('question chat (CHAT-1)', () => {
  test('guests are asked to sign in', async ({ page }) => {
    await page.goto('/questions/add-two-numbers');
    await page.getByRole('tab', { name: 'Chat' }).click();
    await expect(page.getByRole('tabpanel').getByRole('link', { name: 'Sign in' })).toBeVisible();
  });

  test('messages arrive live and show as text, never HTML (AC-CHAT-1.2, 4.2)', async ({
    browser,
  }) => {
    const asha = await person(browser);
    const ravi = await person(browser);
    await openChat(asha.page);
    await openChat(ravi.page);

    const html = `<img src=x onerror="document.title='hacked'"> try a map ${Date.now()}`;
    await say(asha.page, html);
    await expect(asha.page.getByRole('textbox', { name: 'Message' })).toHaveValue('');
    // Ravi sees it without reloading, as the literal text.
    const log = ravi.page.getByRole('log', { name: 'Messages' });
    await expect(log.getByText(html, { exact: true })).toBeVisible();
    await expect(log.locator('img')).toHaveCount(0);
    expect(await ravi.page.title()).not.toBe('hacked');
    await axe(ravi.page);

    // Deleting your own removes it for everyone.
    await asha.page.getByRole('button', { name: `Delete message from ${asha.username}` }).click();
    await expect(log.getByText(html, { exact: true })).toHaveCount(0);
  });

  test('a reported message reaches admins, who delete it and mute the author (CHAT-4)', async ({
    browser,
  }) => {
    const writer = await person(browser);
    const reader = await person(browser);
    const text = `buy cheap answers ${Date.now()}`;
    await openChat(writer.page);
    await say(writer.page, text);
    await openChat(reader.page);
    await reader.page
      .getByRole('button', { name: `Report message from ${writer.username}` })
      .click();
    const dialog = reader.page.getByRole('dialog', { name: 'Report this message' });
    await dialog.getByRole('textbox', { name: 'What’s wrong?' }).fill('Spam');
    await dialog.getByRole('button', { name: 'Report' }).click();
    await expect(
      reader.page.getByText('Reported. An admin will look at it.', { exact: true }),
    ).toBeVisible();

    const admin = await person(browser);
    await admin.page.request.post(`${fake}/__fake/role`, {
      data: { email: admin.email, role: 'ADMIN' },
    });
    await admin.page.goto('/admin/chat-reports');
    const item = admin.page.getByRole('listitem').filter({ hasText: text });
    await expect(item.getByText('Reported by')).toContainText(reader.username);
    await axe(admin.page);
    await item.getByRole('button', { name: 'Resolve' }).click();
    const resolve = admin.page.getByRole('dialog', { name: 'Resolve this report' });
    await expect(resolve.getByRole('checkbox', { name: 'Delete the message' })).toBeChecked();
    await resolve.getByLabel(`Mute ${writer.username} in chat`).selectOption('1d');
    await resolve.getByRole('textbox', { name: 'Reason' }).fill('Spam in chat');
    await resolve.getByRole('button', { name: 'Close report' }).click();
    await expect(admin.page.getByText('Report closed', { exact: true })).toBeVisible();
    await expect(admin.page.getByRole('listitem').filter({ hasText: text })).toHaveCount(0);

    // The message is gone, and its author is told when the mute ends.
    await expect(
      writer.page.getByRole('log', { name: 'Messages' }).getByText(text, { exact: true }),
    ).toHaveCount(0);
    await say(writer.page, 'sorry');
    await expect(writer.page.getByText(/You’re muted until/)).toBeVisible();
  });
});

test.describe('contest chat (CHAT-2, CHAT-3)', () => {
  test('one room for registered people; only announcements while it runs', async ({ browser }) => {
    const { slug, organizer } = await publishedContest(browser);
    const outsider = await person(browser);
    await outsider.page.goto(`/contests/${slug}`);
    await expect(outsider.page.getByRole('heading', { name: 'Chat' })).toHaveCount(0);

    const player = await person(browser);
    await player.page.goto(`/contests/${slug}`);
    await player.page.getByRole('button', { name: 'Register' }).click();
    await expect(
      player.page.getByRole('region', { name: 'Your place' }).getByText('You’re registered'),
    ).toBeVisible();
    await expect(player.page.getByRole('heading', { name: 'Chat' })).toBeVisible();
    await say(player.page, 'Good luck everyone!');
    await expect(player.page.getByRole('log').getByText('Good luck everyone!')).toBeVisible();

    await player.page.request.post(`${fake}/__fake/shift-event`, {
      data: {
        slug,
        startsAt: new Date(Date.now() - 60_000).toISOString(),
        endsAt: new Date(Date.now() + hour).toISOString(),
      },
    });
    await player.page.reload();
    await expect(player.page.getByText(/only announcements from its organizers/)).toBeVisible();
    await expect(player.page.getByRole('textbox', { name: 'Message' })).toHaveCount(0);
    await axe(player.page);

    await organizer.goto(`/contests/${slug}`);
    await organizer.getByRole('checkbox', { name: 'Post as an announcement' }).check();
    await say(organizer, 'Question 2 has a fixed example.');
    const note = player.page
      .getByRole('log')
      .getByRole('listitem')
      .filter({ hasText: 'Question 2 has a fixed example.' });
    await expect(note.getByText('Announcement')).toBeVisible();
  });
});
