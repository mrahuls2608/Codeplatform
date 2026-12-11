import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signUp } from '../support/auth';

async function axe(page: Page) {
  const violations = (
    await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
  ).violations.map((v) => `${v.id}: ${v.help}`);
  expect(violations).toEqual([]);
}

/** Opens the setup page and starts a test with these counts. */
async function start(page: Page, coding: number, mcqs: number) {
  await page.goto('/mock-tests');
  await page.getByLabel('Coding questions').selectOption(String(coding));
  await page.getByLabel('MCQs').selectOption(String(mcqs));
  await expect(page.getByRole('status').filter({ hasText: 'available' })).toBeVisible();
  await page.getByRole('button', { name: 'Start test' }).click();
  await expect(page).toHaveURL(/\/mock-tests\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('timer', { name: 'Time left' })).toBeVisible();
}

const nav = (page: Page) => page.getByRole('navigation', { name: 'Questions' });

test.describe('mock tests (MOCK-1 to MOCK-5)', () => {
  test('signed-out people are sent to sign in', async ({ page }) => {
    await page.goto('/mock-tests');
    await expect(page).toHaveURL(/\/signin\?returnTo=%2Fmock-tests/);
  });

  test('the setup shows what is available, and stops when too few match', async ({ page }) => {
    await signUp(page);
    await page.goto('/mock-tests');
    await expect(page.getByRole('heading', { name: 'Your tests' })).toBeVisible();
    await expect(page.getByText('No tests yet.')).toBeVisible();
    await axe(page);

    await page.getByLabel('Coding questions').selectOption('3');
    await page.getByLabel('MCQs').selectOption('5');
    const status = page.getByRole('status').filter({ hasText: 'available' });
    await expect(status).toContainText('2 of 3 coding · 3 of 5 MCQs available.');
    await expect(status).toContainText('Choose fewer');
    await expect(page.getByRole('button', { name: 'Start test' })).toBeDisabled();

    await page.getByLabel('Coding questions').selectOption('0');
    await page.getByLabel('MCQs').selectOption('0');
    await expect(page.getByText('Choose at least one question.').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start test' })).toBeDisabled();
  });

  test('take a test: answer, submit code, finish, read the report', async ({ page }) => {
    await signUp(page);
    await page.goto('/mock-tests');
    await page.getByLabel('Coding questions').selectOption('1');
    await page.getByLabel('MCQs').selectOption('0');
    await page.getByLabel('Difficulty').selectOption('EASY');
    await page.getByRole('checkbox', { name: 'Math' }).check({ force: true });
    await expect(page.getByRole('status').filter({ hasText: 'available' })).toContainText(
      '1 of 1 coding',
    );
    await page.getByRole('button', { name: 'Start test' }).click();
    await expect(page.getByRole('timer', { name: 'Time left' })).toHaveText(/59:5\d|1:00:00/);

    // The coding screen inside a test: no hints, no way back to the list.
    await expect(page.getByRole('heading', { level: 1, name: 'Add Two Numbers' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Hints' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: '← Questions' })).toHaveCount(0);
    const editor = page.getByRole('textbox', { name: /code$/ });
    await editor.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText('def solve(a, b):\n    return a + b');
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(
      page.getByRole('region', { name: 'Result' }).getByText('Accepted').first(),
    ).toBeVisible();
    await expect(nav(page).getByRole('button', { name: /Question 1: .*answered/ })).toBeVisible();

    await page.getByRole('button', { name: 'Finish' }).click();
    const dialog = page.getByRole('dialog', { name: 'Finish the test?' });
    await expect(dialog).toContainText("You've answered every question.");
    await dialog.getByRole('button', { name: 'Finish test' }).click();

    await expect(page).toHaveURL(/\/mock-tests\/[0-9a-f-]{36}\/report$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Test report' })).toBeVisible();
    await expect(page.getByRole('img', { name: '100% scored' })).toBeVisible();
    await expect(page.getByText('10 / 10 points')).toBeVisible();
    await expect(page.getByText('1 Submit before the end')).toBeVisible();
    await axe(page);

    await page.getByLabel('What to work on next').fill('Practise edge cases.');
    await page.getByRole('button', { name: 'Save notes' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('What to work on next')).toHaveValue('Practise edge cases.');

    await page.getByRole('link', { name: '← Mock tests' }).click();
    const row = page.getByRole('row').filter({ hasText: '10 / 10 (100%)' });
    await expect(row).toBeVisible();
    await expect(row.getByRole('link', { name: 'Report' })).toBeVisible();
  });

  test('MCQs save on change and are marked; a wrong pick shows the right one', async ({ page }) => {
    await signUp(page);
    await start(page, 0, 3);
    await axe(page);

    // Question 1: binary search, one answer. Pick the right one.
    await expect(page.getByRole('heading', { name: 'Binary search time' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Choose one' })).toBeVisible();
    await page.getByRole('radio', { name: 'O(log n)' }).check();
    await expect(page.getByText('Saved')).toBeVisible();

    // Question 2 by the footer: pick the wrong one.
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('radio', { name: 'First in, first out' }).check();
    await expect(page.getByText('Saved')).toBeVisible();

    // Question 3 by the navigation: two right options, choose both.
    await nav(page)
      .getByRole('button', { name: /^Question 3/ })
      .click();
    await expect(page.getByRole('group', { name: 'Choose all that apply' })).toBeVisible();
    await page.getByRole('checkbox', { name: 'Merge sort' }).check();
    await page.getByRole('checkbox', { name: 'Insertion sort' }).check();
    await expect(page.getByText('Saved')).toBeVisible();

    // Answers survive a reload.
    await page.reload();
    await nav(page)
      .getByRole('button', { name: /^Question 3/ })
      .click();
    await expect(page.getByRole('checkbox', { name: 'Merge sort' })).toBeChecked();
    await expect(page.getByText('Question 3 of 3 · 3 answered')).toBeVisible();

    // While it runs, the setup page offers Resume in place of a new test.
    const testUrl = page.url();
    await page.goto('/mock-tests');
    await expect(page.getByRole('region', { name: 'You have a test running' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start test' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Resume the test' }).click();

    await page.getByRole('button', { name: 'Finish' }).click();
    await page
      .getByRole('dialog', { name: 'Finish the test?' })
      .getByRole('button', { name: 'Finish test' })
      .click();
    await expect(page.getByText('4 / 6')).toBeVisible();
    const stack = page.getByRole('listitem').filter({ hasText: 'Stack order' });
    await expect(stack.getByText('0 / 2 points')).toBeVisible();
    await expect(stack.getByText('Your pick')).toBeVisible();
    await stack.getByText('Explanation').click();
    await expect(stack.getByText('newest item leaves first')).toBeVisible();

    // The test screen of a finished test opens the report.
    await page.goto(testUrl);
    await expect(page).toHaveURL(`${testUrl}/report`);
  });

  test('the report waits until the test ends', async ({ page }) => {
    await signUp(page);
    await start(page, 0, 1);
    const testUrl = page.url();
    await page.goto(`${testUrl}/report`);
    await expect(page).toHaveURL(testUrl);
  });

  test('when time runs out the test closes and the report opens', async ({ page }) => {
    await signUp(page);
    await start(page, 0, 1);
    await page.getByRole('radio', { name: 'O(log n)' }).check();
    await expect(page.getByText('Saved')).toBeVisible();
    const id = page.url().split('/').at(-1)!;
    const moved = await page.request.post('http://127.0.0.1:3101/__fake/expire', {
      data: { id },
    });
    expect(moved.ok()).toBe(true);
    // The clock is read from the server again on reload.
    await page.reload();
    await expect(page).toHaveURL(/\/report$/, { timeout: 10_000 });
    await expect(page.getByText('2 / 2 points')).toBeVisible();
  });

  test('the header links to mock tests', async ({ page }) => {
    await signUp(page);
    await page.goto('/');
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Mock tests' })
      .click();
    await expect(page).toHaveURL('/mock-tests');
  });
});
