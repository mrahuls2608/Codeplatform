import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '../support/test';
import { signUp } from '../support/auth';

async function axe(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
}

/** Replaces everything in the CodeMirror editor. */
async function typeCode(page: Page, code: string) {
  const editor = page.getByRole('textbox', { name: /code$/ });
  await editor.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(code);
}

test.describe('the question list', () => {
  test('lists questions and combines filters in the address (AC-PRAC-1.2)', async ({ page }) => {
    await page.goto('/');
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Questions' })
      .click();
    await expect(page.getByRole('heading', { name: 'Questions', level: 1 })).toBeVisible();
    await expect(page.getByRole('rowheader')).toHaveText(['Add Two Numbers', 'Longest Word']);
    // Guests have no Status filter.
    await expect(page.getByRole('combobox', { name: 'Status' })).toHaveCount(0);
    await axe(page);

    await page.getByRole('combobox', { name: 'Topic' }).selectOption('strings');
    await page.getByRole('combobox', { name: 'Difficulty' }).selectOption('MEDIUM');
    await page.getByRole('button', { name: 'Filter' }).click();
    await expect(page).toHaveURL(/difficulty=MEDIUM/);
    await expect(page).toHaveURL(/topic=strings/);
    await expect(page.getByRole('rowheader')).toHaveText(['Longest Word']);

    await page.getByRole('searchbox', { name: 'Title' }).fill('nothing like this');
    await page.getByRole('button', { name: 'Filter' }).click();
    await expect(page.getByText('No questions match these filters.')).toBeVisible();
    await page.getByRole('link', { name: 'Clear filters' }).click();
    await expect(page.getByRole('rowheader')).toHaveCount(2);
  });
});

test.describe('the coding screen', () => {
  test('guests can read a question but are asked to sign in to run', async ({ page }) => {
    await page.goto('/questions/add-two-numbers');
    await expect(page.getByRole('heading', { name: 'Add Two Numbers', level: 1 })).toBeVisible();
    // Markdown is shown, HTML is never rendered (AC-PRAC-2.2).
    await expect(page.locator('.statement strong')).toHaveText('a + b');
    await expect(page.locator('.statement img')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Example 1' })).toContainText('1 + 2 = 3');
    await expect(page.getByRole('button', { name: 'Run' })).toBeDisabled();
    await page.getByRole('link', { name: 'Sign in' }).first().click();
    await expect(page).toHaveURL(/\/signin\?returnTo=%2Fquestions%2Fadd-two-numbers/);
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`the editor is dark like the rest of the coding screen, on a ${colorScheme} device`, async ({
      browser,
    }) => {
      const page = await browser.newPage({ colorScheme });
      await page.goto('/questions/add-two-numbers');
      const editor = page.locator('.cm-editor');
      // Code style's deep surface (#1a1112 in Normal), not the light page's paper.
      await expect(editor).toHaveCSS('background-color', 'rgb(26, 17, 18)');
      await expect(page.locator('.cm-gutters')).toHaveCSS('background-color', 'rgb(26, 17, 18)');
      // Keywords use the dark syntax colors, not CodeMirror's light defaults.
      await expect(editor.getByText('def', { exact: true })).toHaveCSS(
        'color',
        'rgb(201, 162, 255)',
      );
      await page.close();
    });
  }

  test('a missing question is not found', async ({ page }) => {
    expect((await page.goto('/questions/no-such-question'))?.status()).toBe(404);
  });

  test('Run, then Submit, shows results and marks the question solved', async ({ page }) => {
    await signUp(page);
    await page.goto('/questions/add-two-numbers');
    await expect(page.getByRole('textbox', { name: 'Python code' })).toContainText(
      'def solve(a, b)',
    );

    await typeCode(page, 'def solve(a, b):\n    return WRONG');
    await page.getByRole('button', { name: 'Run' }).click();
    const result = page.getByRole('region', { name: 'Result' });
    await expect(result.getByText('Wrong answer').first()).toBeVisible();
    await expect(result).toContainText('Returned42');
    await expect(result).toContainText('debug line');

    await typeCode(page, 'def solve(a, b):\n    return a + b');
    // Ctrl/⌘ + Enter submits.
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(result.getByText('Accepted').first()).toBeVisible();
    await expect(result).toContainText('3 of 3 tests passed');
    await expect(result).toContainText('Hidden tests show only their verdict.');

    await page.getByRole('tab', { name: 'Submissions' }).click();
    await expect(page.getByRole('tabpanel').getByText('Accepted')).toBeVisible();

    await page.goto('/questions');
    await expect(
      page.getByRole('row', { name: /Add Two Numbers/ }).getByText('Solved'),
    ).toBeAttached();
  });

  test('code is kept per language after a reload (AC-PRAC-3.1)', async ({ page }) => {
    await signUp(page);
    await page.goto('/questions/longest-word');
    await typeCode(page, 'def solve(words):\n    return max(words, key=len)');
    await page.getByRole('combobox', { name: 'Language' }).selectOption('JAVA');
    await expect(page.getByRole('textbox', { name: 'Java code' })).toContainText('class Solution');
    await page.reload();
    // The language choice is remembered too.
    await expect(page.getByRole('combobox', { name: 'Language' })).toHaveValue('JAVA');
    await page.getByRole('combobox', { name: 'Language' }).selectOption('PYTHON');
    await expect(page.getByRole('textbox', { name: 'Python code' })).toContainText(
      'max(words, key=len)',
    );
  });

  test('a compile error shows the compiler output', async ({ page }) => {
    await signUp(page);
    await page.goto('/questions/add-two-numbers');
    await typeCode(page, 'SYNTAX');
    await page.getByRole('button', { name: 'Run' }).click();
    await expect(page.getByRole('region', { name: 'Result' })).toContainText('SyntaxError');
  });

  test('hints come one at a time, then the solution (AC-PRAC-4.1)', async ({ page }) => {
    await signUp(page);
    await page.goto('/questions/add-two-numbers');
    await page.getByRole('tab', { name: 'Hints' }).click();
    await page.getByRole('button', { name: 'Show a hint' }).click();
    await expect(page.getByRole('region', { name: 'Hint 1' })).toContainText('Use the plus sign.');
    await expect(page.getByRole('region', { name: 'Hint 2' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Show the next hint' }).click();
    await expect(page.getByRole('region', { name: 'Hint 2' })).toBeVisible();
    await expect(page.getByRole('button', { name: /next hint/ })).toHaveCount(0);
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'Show the solution' }).click();
    await expect(page.getByRole('region', { name: 'Solution' })).toContainText('a + b');
  });

  test('the divider moves with the keyboard and passes axe', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/questions/add-two-numbers');
    const divider = page.getByRole('separator', { name: /Resize/ });
    await expect(divider).toHaveAttribute('aria-valuenow', '50');
    await divider.focus();
    await page.keyboard.press('ArrowRight');
    await expect(divider).toHaveAttribute('aria-valuenow', '55');
    await axe(page);
  });
});
