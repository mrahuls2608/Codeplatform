import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '../support/test';

/**
 * NFR-6 checks that can be automated (docs/testing.md §7): at 400% zoom a
 * 1280 px window is 320 px wide, and nothing may need sideways scrolling
 * (WCAG 1.4.10). Forced colours (Windows high contrast) must keep every page
 * usable.
 */
const pages = [
  '/',
  '/questions',
  '/contests',
  '/rankings',
  '/signin',
  '/signup',
  '/terms',
  '/guides/hiring',
];

test.describe('400% zoom: 320 px wide', () => {
  test.use({ viewport: { width: 320, height: 640 } });
  for (const path of pages) {
    test(`${path} fits without sideways scrolling`, async ({ page }) => {
      await page.goto(path);
      await page.waitForFunction(() => document.title !== '');
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});

test.describe('forced colours', () => {
  test.use({ forcedColors: 'active' });
  for (const path of ['/', '/signin', '/privacy']) {
    test(`${path} passes axe`, async ({ page }) => {
      await page.goto(path);
      await page.waitForFunction(() => document.title !== '');
      const violations = (
        await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze()
      ).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
      expect(violations).toEqual([]);
    });
  }
});
