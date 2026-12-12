import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '../support/test';
import { newPerson, signUp } from '../support/auth';

const fake = 'http://127.0.0.1:3101';
const hour = 3_600_000;

async function axe(page: Page) {
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running'),
  );
  await page.waitForFunction(() => document.title !== '');
  const violations = (
    await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
  ).violations.map((v) => `${v.id}: ${v.help}`);
  expect(violations).toEqual([]);
}

/**
 * Stands in for Razorpay Checkout: the fake names each order `order_pay_…` or
 * `order_leave_…`, and the stub pays or closes the window to match.
 */
async function stubCheckout(page: Page) {
  await page.addInitScript(() => {
    type Options = {
      order_id: string;
      handler: (r: { razorpay_payment_id: string }) => void;
      modal: { ondismiss: () => void };
    };
    (window as unknown as { Razorpay: unknown }).Razorpay = class {
      constructor(private options: Options) {}
      open() {
        const o = this.options;
        setTimeout(() =>
          o.order_id.startsWith('order_pay')
            ? o.handler({ razorpay_payment_id: 'pay_fake' })
            : o.modal.ondismiss(),
        );
      }
      on() {}
    };
  });
}

/** A contest account with a four-question draft, which needs paying for. */
async function paidDraft(page: Page, checkout: 'pay' | 'leave' = 'pay') {
  const title = `Spring cup ${Math.random().toString(36).slice(2, 7)}`;
  const person = newPerson();
  const email = `${person.username}@club${Math.random().toString(36).slice(2, 8)}.in`;
  await signUp(page, { ...person, email });
  await page.request.post(`${fake}/__fake/verify`, { data: { email } });
  const ws = (await (
    await page.request.post('/api/v1/workspaces', {
      data: { type: 'CONTEST', name: 'Byte Club', email },
    })
  ).json()) as { id: string };
  await page.request.post(`${fake}/__fake/payments`, { data: { workspaceId: ws.id, checkout } });
  const ids: string[] = [];
  for (const title of ['Two sums', 'Longest run', 'Bridges', 'Parity']) {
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
  ).json()) as { id: string };
  await page.request.patch(`/api/v1/workspaces/${ws.id}/events/${event.id}`, {
    data: { description: 'Four problems.' },
  });
  await page.request.put(`/api/v1/workspaces/${ws.id}/events/${event.id}/questions`, {
    data: ids.map((questionId) => ({ questionId, points: 100 })),
  });
  return { workspaceId: ws.id, eventId: event.id, title };
}

test.describe('payments', () => {
  test('pay to publish, buy places, then read the receipt', async ({ page }) => {
    await stubCheckout(page);
    const { workspaceId, eventId, title } = await paidDraft(page);
    await page.goto(`/w/${workspaceId}/events/${eventId}`);
    await page.getByRole('button', { name: /^Pay ₹.* and publish$/ }).click();
    await expect(page.getByText('Paid and published').first()).toBeVisible();

    await page.getByRole('spinbutton', { name: 'Places' }).fill('40');
    await page.getByRole('button', { name: 'Add places to this contest' }).click();
    await expect(page.getByText('Now 40 places').first()).toBeVisible();

    await page.goto(`/w/${workspaceId}`);
    const payments = page.getByRole('region', { name: 'Payments' });
    await expect(payments.getByRole('link', { name: title })).toHaveCount(2);
    await expect(payments.getByText('3 free contests left', { exact: false })).toBeVisible();
    await axe(page);

    await payments.getByRole('link', { name: title }).last().click();
    await expect(page.getByRole('heading', { level: 1, name: /^CP-/ })).toBeVisible();
    await expect(page.getByRole('cell', { name: '1 extra questions' })).toBeVisible();
    await expect(page.getByRole('row', { name: /Total/ })).toContainText('₹1,099.00');
    await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeVisible();
    await axe(page);
  });

  test('closing the checkout leaves the draft as it was', async ({ page }) => {
    await stubCheckout(page);
    const { workspaceId, eventId } = await paidDraft(page, 'leave');
    await page.goto(`/w/${workspaceId}/events/${eventId}`);
    await page.getByRole('button', { name: /^Pay ₹.* and publish$/ }).click();
    await expect(page.getByText('Payment cancelled. Nothing was charged.')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Pay ₹.* and publish$/ })).toBeEnabled();
  });

  test('admins set prices and refund an order', async ({ page, browser }) => {
    const owner = await (await browser.newContext()).newPage();
    await stubCheckout(owner);
    const { workspaceId, eventId, title } = await paidDraft(owner);
    await owner.goto(`/w/${workspaceId}/events/${eventId}`);
    await owner.getByRole('button', { name: /^Pay ₹.* and publish$/ }).click();
    await expect(owner.getByText('Paid and published').first()).toBeVisible();

    const person = newPerson();
    await signUp(page, person);
    await page.request.post(`${fake}/__fake/role`, {
      data: { email: person.email, role: 'ADMIN' },
    });
    await page.goto('/admin/prices');
    const contest = page.getByRole('form', { name: 'Contest accounts prices' });
    await contest.getByRole('textbox', { name: 'Base fee per event (₹)' }).fill('abc');
    await contest.getByRole('button', { name: 'Save contest accounts prices' }).click();
    await expect(contest.getByText('Enter an amount in rupees')).toBeVisible();
    await expect(contest.getByText('Say why, for the audit log.')).toBeVisible();
    await axe(page);
    await contest.getByRole('textbox', { name: 'Base fee per event (₹)' }).fill('799');
    await contest.getByRole('textbox', { name: 'Reason' }).fill('Launch offer');
    await contest.getByRole('button', { name: 'Save contest accounts prices' }).click();
    await expect(page.getByText('Contest accounts prices saved').first()).toBeVisible();
    await expect(contest.getByRole('textbox', { name: 'Base fee per event (₹)' })).toHaveValue(
      '799',
    );

    await page.goto('/admin/payments?status=PAID');
    const row = page.getByRole('listitem').filter({ hasText: title }).first();
    await expect(row).toContainText('Paid');
    await axe(page);
    await row.getByRole('button', { name: /^Refund CP-/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox').fill('Organizer cancelled');
    await dialog.getByRole('button', { name: 'Refund' }).click();
    await expect(page.getByText('Refund started').first()).toBeVisible();
    await page.goto('/admin/payments?status=REFUNDED');
    await expect(page.getByRole('listitem').filter({ hasText: title }).first()).toContainText(
      'Refunded',
    );
  });
});
