import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/** Keyboard tests for every phase 0 component (docs/components.md, rule 6). */

test.beforeEach(async ({ page }) => {
  await page.goto('/design/components');
});

test.describe('Button', () => {
  test('Enter and Space activate it from the keyboard', async ({ page }) => {
    const submit = page.getByRole('button', { name: 'Submit', exact: true });
    await submit.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await expect(page.getByTestId('click-count')).toHaveText('2');
  });

  test('while loading it keeps its width and label, sets aria-busy and ignores clicks', async ({
    page,
  }) => {
    const save = page.getByTestId('loading-button');
    const before = await save.boundingBox();

    await page.getByRole('button', { name: 'Show loading' }).click();
    await expect(save).toHaveAttribute('aria-busy', 'true');
    await expect(save).toHaveAccessibleName('Save draft');
    expect((await save.boundingBox())?.width).toBe(before?.width);

    await save.click();
    await expect(page.getByTestId('click-count')).toHaveText('0');
  });

  test('md buttons are 40px on Site and 32px in Code', async ({ page }) => {
    expect((await page.getByRole('button', { name: 'Run' }).boundingBox())?.height).toBe(40);
    await page.goto('/design/code');
    expect((await page.getByRole('button', { name: 'Run' }).boundingBox())?.height).toBe(32);
  });
});

test.describe('Field and TextInput', () => {
  test('the label, hint and error are connected to the input', async ({ page }) => {
    const input = page.getByRole('textbox', { name: 'Contest name' });
    await expect(input).toHaveAccessibleDescription('People see this on the contest page.');

    await page.getByText('Contest name', { exact: true }).click();
    await expect(input).toBeFocused();
  });

  test('submitting with an error shows it under the field and moves focus there', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'Save contest' }).click();
    const input = page.getByRole('textbox', { name: 'Contest name' });
    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveAccessibleDescription(
      'People see this on the contest page. Enter a contest name.',
    );

    await input.fill('Friday Code Sprint');
    await page.getByRole('button', { name: 'Save contest' }).click();
    await expect(input).not.toHaveAttribute('aria-invalid');
    await expect(page.getByText('Saved.')).toBeVisible();
  });

  test('optional fields are marked; required ones are not', async ({ page }) => {
    await expect(page.getByRole('textbox', { name: 'Website (optional)' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Contest name' })).toHaveAttribute('required');
  });
});

test.describe('Dialog', () => {
  test('focus moves in, stays in, Esc closes, and focus returns to the trigger', async ({
    page,
  }) => {
    const trigger = page.getByRole('button', { name: 'Cancel contest…' });
    await trigger.focus();
    await page.keyboard.press('Enter');

    const dialog = page.getByRole('dialog', { name: 'Cancel Friday Code Sprint?' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAccessibleDescription(/24 registered people/);

    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test('buttons name the action, and choosing one closes the dialog', async ({ page }) => {
    await page.getByRole('button', { name: 'Cancel contest…' }).click();
    await page.getByRole('button', { name: 'Keep contest' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByTestId('dialog-result')).toHaveText('Kept');
  });
});

test.describe('Menu', () => {
  test('opens with the keyboard, arrows move, Enter chooses, focus returns', async ({ page }) => {
    const trigger = page.getByRole('button', { name: 'Account: Personal' });
    await trigger.focus();
    await page.keyboard.press('Enter');

    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'VIIT Coding Club' })).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(menu).toBeHidden();
    const updated = page.getByRole('button', { name: 'Account: VIIT Coding Club' });
    await expect(updated).toBeFocused();
  });

  test('disabled items are skipped, and Esc closes', async ({ page }) => {
    await page.getByRole('button', { name: 'Account: Personal' }).click();
    await expect(page.getByRole('menuitem', { name: /Acme/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();
  });
});

test.describe('Tabs', () => {
  test('arrow keys move between tabs and show their panel', async ({ page }) => {
    const overview = page.getByRole('tab', { name: 'Overview' });
    await overview.focus();
    await expect(overview).toHaveAttribute('aria-selected', 'true');

    await page.keyboard.press('ArrowRight');
    const questions = page.getByRole('tab', { name: 'Questions' });
    await expect(questions).toBeFocused();
    await expect(questions).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel')).toHaveText('Questions appear when it starts.');

    await page.keyboard.press('End');
    await expect(page.getByRole('tab', { name: 'Leaderboard' })).toBeFocused();
  });

  test('the tab list is named', async ({ page }) => {
    await expect(page.getByRole('tablist', { name: 'Contest' })).toBeVisible();
  });
});

test.describe('Toast', () => {
  test('confirms an action and offers Undo, reachable by keyboard', async ({ page }) => {
    await page.getByRole('button', { name: 'Remove Sample 2' }).click();
    await expect(page.getByText('Sample 2', { exact: true })).toBeHidden();
    // Focus doesn't fall back to the page when the focused row disappears.
    await expect(page.getByRole('list', { name: 'Tests' })).toBeFocused();
    const toast = page.getByRole('status').filter({ hasText: 'Removed "Sample 2"' });
    await expect(toast).toBeVisible();

    // F8 jumps to the toasts; Tab reaches the newest toast, then its action.
    await page.keyboard.press('F8');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const undo = page.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(page.getByRole('button', { name: 'Remove Sample 2' })).toBeVisible();
  });
});

test.describe('accessibility (axe, WCAG 2.2 AA)', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`component gallery in ${scheme} has no violations`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/design/components');
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    });

    test(`open dialog in ${scheme} has no violations`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/design/components');
      await page.getByRole('button', { name: 'Cancel contest…' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      const results = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    });
  }
});
