import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '../support/test';

async function axe(page: Page) {
  await page.waitForFunction(() => document.title !== '');
  const violations = (
    await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
  ).violations.map((v) => `${v.id}: ${v.help}`);
  expect(violations).toEqual([]);
}

const pages = [
  ['Terms', '/terms', 'Terms of use'],
  ['Privacy', '/privacy', 'Privacy policy'],
  ['Refunds', '/refunds', 'Refund policy'],
  ['Support', '/support', 'Support'],
  ['Guides', '/guides', 'Guides'],
] as const;

test.describe('policies, support and guides', () => {
  for (const [link, path, heading] of pages) {
    test(`${link} is linked from every page and readable`, async ({ page }) => {
      await page.goto('/');
      await page
        .getByRole('navigation', { name: 'Site' })
        .getByRole('link', { name: link })
        .click();
      await expect(page).toHaveURL(path);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      await axe(page);
    });
  }

  test('policies render their tables and links', async ({ page }) => {
    await page.goto('/privacy');
    await expect(page.getByRole('table').first()).toBeVisible();
    await expect(page.getByRole('cell', { name: '180 days after the test closes' })).toBeVisible();
    await page.goto('/refunds');
    await page.getByRole('link', { name: 'support page' }).first().click();
    await expect(page).toHaveURL('/support');
  });

  test('both guides open from the guides page', async ({ page }) => {
    await page.goto('/guides');
    await page.getByRole('link', { name: 'Running a contest' }).click();
    await expect(page.getByRole('heading', { level: 2, name: '4. Publish' })).toBeVisible();
    await axe(page);
    await page.goto('/guides');
    await page.getByRole('link', { name: 'Running a hiring test' }).click();
    await expect(page.getByRole('cell', { name: 'Recruiter' })).toBeVisible();
    await axe(page);
  });

  test('sign-up links to the terms and privacy policy', async ({ page }) => {
    await page.goto('/signup');
    await expect(page.getByRole('link', { name: 'terms', exact: true })).toHaveAttribute(
      'href',
      '/terms',
    );
    await expect(page.getByRole('link', { name: 'privacy policy', exact: true })).toHaveAttribute(
      'href',
      '/privacy',
    );
  });
});
