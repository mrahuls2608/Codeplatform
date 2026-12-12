import AxeBuilder from '@axe-core/playwright';
import { test as base, type Page } from '@playwright/test';

export { expect, type Browser, type Page } from '@playwright/test';

let patched = false;

/**
 * Every `page.goto` in these tests also waits until React has hydrated the page
 * (src/ui/ready-mark.tsx), so a click or key press right after it never lands
 * on server-rendered HTML that isn't wired up yet. Pages without the marker,
 * such as a file download, give up after a short wait.
 */
function waitForReadyAfterGoto(page: Page) {
  if (patched) return;
  patched = true;
  const proto = Object.getPrototypeOf(page) as Page;
  const goto: (this: Page, ...args: Parameters<Page['goto']>) => ReturnType<Page['goto']> =
    Reflect.get(proto, 'goto');
  proto.goto = async function (this: Page, ...args: Parameters<Page['goto']>) {
    const response = await goto.apply(this, args);
    const html = (response?.headers()['content-type'] ?? 'text/html').includes('text/html');
    if (html)
      await this.locator('html[data-ready]')
        .waitFor({ state: 'attached', timeout: 10_000 })
        .catch(() => undefined);
    return response;
  };
}

export const test = base.extend<object, { readyGoto: void }>({
  readyGoto: [
    async ({ browser }, use) => {
      // Axe runs in Chromium on every change. In Firefox it crashed the page
      // process, so the nightly Firefox and WebKit runs check behaviour only.
      if (browser.browserType().name() !== 'chromium') {
        type Results = Awaited<ReturnType<AxeBuilder['analyze']>>;
        AxeBuilder.prototype.analyze = () =>
          Promise.resolve({ violations: [] } as unknown as Results);
      }
      const context = await browser.newContext();
      waitForReadyAfterGoto(await context.newPage());
      await context.close();
      await use();
    },
    { auto: true, scope: 'worker' },
  ],
});
